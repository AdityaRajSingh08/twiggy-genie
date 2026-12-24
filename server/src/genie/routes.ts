import {
  generateId, pipeUIMessageStreamToResponse, toUIMessageStream, type LanguageModel, type UIMessage,
} from "ai";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { callerOf } from "../auth/middleware.js";
import type { Db } from "../db/pool.js";
import { AppError } from "../http/errors.js";
import { deliveryPoint } from "../profile/delivery-point.js";
import { requireProfile } from "../profile/profile.js";
import { runGenie } from "./agent.js";

const chatInput = z.strictObject({
  text: z.string().trim().min(1).max(2000),
  /** True if the text came from speech recognition, which can mishear. */
  spoken: z.boolean().default(false),
});

async function loadChat(db: Db, userId: string): Promise<UIMessage[]> {
  const { rows } = await db.query<{ messages: UIMessage[] }>("SELECT messages FROM chats WHERE user_id = $1", [userId]);
  return rows[0]?.messages ?? [];
}
async function saveChat(db: Db, userId: string, messages: UIMessage[]): Promise<void> {
  await db.query(
    `INSERT INTO chats (user_id, messages) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET messages = EXCLUDED.messages, updated_at = now()`,
    [userId, JSON.stringify(messages.slice(-60))],
  );
}

export function genieRoutes(db: Db, model: LanguageModel | null, session: RequestHandler, limit: RequestHandler): Router {
  const router = Router();
  // One reply at a time per user, so two turns cannot edit the same cart and history at once.
  const busy = new Set<string>();

  router.get("/", session, async (req, res) => {
    res.json(await loadChat(db, callerOf(req).userId));
  });

  router.delete("/", session, async (req, res) => {
    const { userId } = callerOf(req);
    if (busy.has(userId)) throw new AppError(409, "CHAT_BUSY", "Genie is still replying.");
    await db.query("DELETE FROM chats WHERE user_id = $1", [userId]);
    res.status(204).end();
  });

  router.post("/", session, limit, async (req, res) => {
    const { userId, token } = callerOf(req);
    const { text, spoken } = chatInput.parse(req.body);
    if (!model) throw new AppError(503, "GENIE_OFFLINE", "Genie has no AI model configured.");
    deliveryPoint(await requireProfile(db, userId)); // Fails early with a clear message if no city is set.
    if (busy.has(userId)) throw new AppError(409, "CHAT_BUSY", "Genie is still replying.");
    busy.add(userId);

    const startedAt = Date.now();
    let stream;
    let close: () => Promise<void>;
    try {
      const history = await loadChat(db, userId);
      const message: UIMessage = { id: generateId(), role: "user", parts: [{ type: "text", text }] };
      const mcpUrl = `http://127.0.0.1:${req.socket.localPort}/mcp`;
      const turn = await runGenie({ db, model, userId, token, mcpUrl, history, message, text, spoken });
      close = turn.close;
      stream = toUIMessageStream({
        stream: turn.stream,
        originalMessages: [...history, message],
        generateMessageId: generateId,
        messageMetadata: ({ part }) =>
          part.type === "finish" ? { usage: part.totalUsage, duration_ms: Date.now() - startedAt } : undefined,
        onError: () => "Genie could not finish this reply. Please try again.",
        onEnd: ({ messages }) => saveChat(db, userId, messages),
      });
    } catch (error) {
      busy.delete(userId);
      throw error;
    }
    // One copy goes to the browser. The other is always read to the end, so the turn finishes and
    // is saved even if the browser disconnects, and no new turn starts before that.
    const [toBrowser, toFinish] = stream.tee();
    void toFinish
      .pipeTo(new WritableStream())
      .catch((error) => console.error("Genie turn did not finish cleanly:", error))
      .finally(() => close().catch(() => {}))
      .finally(() => busy.delete(userId));
    await pipeUIMessageStreamToResponse({ response: res, stream: toBrowser });
  });

  return router;
}
