import { createMCPClient } from "@ai-sdk/mcp";
import { convertToModelMessages, isStepCount, streamText, type LanguageModel, type ToolSet, type UIMessage } from "ai";
import type { Db } from "../db/pool.js";
import { viewCart } from "../orders/cart.js";
import { usualOrder } from "../orders/usual.js";
import { requireProfile } from "../profile/profile.js";
import { couldBeYes, shownConfirmationId } from "./consent.js";
import { replyLanguage } from "./language.js";
import { limitIn, statedLimit } from "./limit.js";
import { genieInstructions } from "./prompt.js";

const MAX_STEPS = 12;
const MAX_HISTORY = 16;

interface Turn {
  db: Db;
  model: LanguageModel;
  userId: string;
  /** Genie is an ordinary MCP client: same endpoint, same token rules as Claude or Cursor. */
  mcpUrl: string;
  token: string;
  history: UIMessage[];
  message: UIMessage;
  text: string;
}

/** Leaves place_order usable only for the preview the user has already seen and seems to accept. */
function gatePlaceOrder(tools: ToolSet, history: UIMessage[], reply: string): ToolSet {
  const { place_order, ...others } = tools;
  const shownId = shownConfirmationId(history);
  if (!place_order?.execute || !shownId || !couldBeYes(reply)) return others;
  if (limitIn(reply)) return others; // "Yes, but under 200" needs a new preview.
  const execute = place_order.execute;
  return {
    ...others,
    place_order: {
      ...place_order,
      execute: (input: { confirmation_id?: string }, options: Parameters<typeof execute>[1]) =>
        input.confirmation_id === shownId
          ? execute(input, options)
          : {
              isError: true,
              content: [{ type: "text", text: "Not ordered. The user has not seen this preview yet. Show it and wait for a yes." }],
            },
    } as ToolSet[string],
  };
}

/** Applies the user's own price limit to search and preview, even if the model forgets it. */
function applyLimit(tools: ToolSet, limit: number | null): ToolSet {
  if (limit === null) return tools;
  const withInput = (name: string, change: (input: any) => object): ToolSet => {
    const tool = tools[name];
    if (!tool?.execute) return {};
    const execute = tool.execute;
    return { [name]: { ...tool, execute: (input: any, options: any) => execute(change(input), options) } as ToolSet[string] };
  };
  return {
    ...tools,
    ...withInput("search_restaurants", (input) => ({ ...input, max_price: Math.min(limit, Number(input.max_price) || limit) })),
    ...withInput("preview_order", (input) => ({ ...input, max_total: limit })),
  };
}

/** Runs tool calls one after another, as asked. A model may ask to add a dish and preview at once. */
function inOrder(tools: ToolSet): ToolSet {
  let last: Promise<unknown> = Promise.resolve();
  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => {
      const { execute } = tool;
      if (!execute) return [name, tool];
      const queued = (input: any, options: any) => {
        const result = last.then(() => execute(input, options));
        last = result.catch(() => {});
        return result;
      };
      return [name, { ...tool, execute: queued } as ToolSet[string]];
    }),
  );
}

/** Runs one turn of the conversation and returns the model's stream. */
export async function runGenie(turn: Turn) {
  const { db, userId, history, message } = turn;
  const profile = await requireProfile(db, userId);
  const [cart, usual] = await Promise.all([viewCart(db, userId, profile), usualOrder(db, userId, profile)]);
  const mcp = await createMCPClient({
    transport: { type: "http", url: turn.mcpUrl, headers: { Authorization: `Bearer ${turn.token}` }, redirect: "error" },
  });
  try {
    const limit = statedLimit([...history, message]);
    const tools = inOrder(gatePlaceOrder(applyLimit((await mcp.tools()) as ToolSet, limit), history, turn.text));
    return streamText({
      model: turn.model,
      instructions: genieInstructions({ profile, cart, usual, now: new Date(), limit, language: replyLanguage([...history, message]) }),
      messages: await convertToModelMessages([...history.slice(-MAX_HISTORY), message]),
      tools,
      stopWhen: isStepCount(MAX_STEPS),
      onEnd: () => mcp.close(),
      onError: async ({ error }) => {
        // Only the message: the full error object contains the whole conversation.
        console.error("Genie failed:", error instanceof Error ? error.message : "unknown error");
        await mcp.close();
      },
    });
  } catch (error) {
    await mcp.close();
    throw error;
  }
}
