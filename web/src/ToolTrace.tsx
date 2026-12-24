import { getToolName, type DynamicToolUIPart, type ToolUIPart } from "ai";

export type ToolPart = ToolUIPart | DynamicToolUIPart;

/** The result of an MCP tool, or null while it runs or if it was refused. */
export function resultOf(part: ToolPart): any {
  if (part.state !== "output-available") return null;
  const output = part.output as { isError?: boolean; structuredContent?: unknown };
  return output.isError ? null : output.structuredContent;
}

function refusalOf(part: ToolPart): string | null {
  if (part.state === "output-error") return "the tool could not run";
  if (part.state !== "output-available") return null;
  const output = part.output as { isError?: boolean; content?: { text?: string }[] };
  if (!output.isError) return null;
  const text = output.content?.[0]?.text ?? "no reason given";
  if (text.startsWith("Input validation error")) return "Genie sent an invalid request, and will correct it";
  try {
    return JSON.parse(text).error.message;
  } catch {
    return text;
  }
}

const RUNNING: Record<string, string> = {
  search_restaurants: "Searching restaurants",
  get_menu: "Reading the menu",
  add_to_cart: "Updating the cart",
  view_cart: "Checking the cart",
  preview_order: "Preparing a preview",
  place_order: "Placing the order",
  track_order: "Checking the order",
  cancel_order: "Cancelling the order",
};

function summary(name: string, input: any, result: any): string {
  switch (name) {
    case "search_restaurants":
      return `Found ${result.total_restaurants} matching restaurant${result.total_restaurants === 1 ? "" : "s"}`;
    case "get_menu":
      return `Read the menu at ${result.restaurant.name}`;
    case "add_to_cart":
      return input?.mode === "set" && input?.quantity === 0 ? "Removed a dish from the cart" : `Updated the cart: ₹${result.total}`;
    case "view_cart":
      return `Checked the cart: ₹${result.total}`;
    case "preview_order":
      return `Prepared a preview: ₹${result.cart.total}, ${result.cart.eta_minutes} min`;
    case "place_order":
      return result.status === "placed" ? "Placed the order" : "Not ordered yet: a second yes is needed";
    case "track_order":
      return `Order status: ${result.status.toLowerCase().replaceAll("_", " ")}`;
    case "cancel_order":
      return "Cancelled the order";
    default:
      return name;
  }
}

/** All of Genie's work for one reply, folded into one line that names every tool. */
export function ToolTraces({ parts, busy }: { parts: ToolPart[]; busy: boolean }) {
  const last = parts.at(-1);
  if (!last) return null;
  return (
    <details className="traces">
      <summary>
        <span>{busy ? `${RUNNING[getToolName(last)] ?? "Working"}…` : `Genie took ${parts.length} step${parts.length === 1 ? "" : "s"}`}</span>
        {parts.map((part) => <code key={part.toolCallId} className={refusalOf(part) ? "refused" : ""}>{getToolName(part)}</code>)}
      </summary>
      {parts.map((part) => <ToolTrace key={part.toolCallId} part={part} />)}
    </details>
  );
}

/** One line per tool call. Opens to show exactly what was sent and returned. */
function ToolTrace({ part }: { part: ToolPart }) {
  const name = getToolName(part);
  const result = resultOf(part);
  const refusal = refusalOf(part);
  return (
    <details className={refusal ? "trace refused" : "trace"}>
      <summary>
        {refusal ? `Refused: ${refusal}` : result ? summary(name, part.input, result) : `${RUNNING[name] ?? name}…`}
        <code>{name}</code>
      </summary>
      <pre>{JSON.stringify({ sent: part.input, returned: result ?? ("output" in part ? part.output : undefined) }, null, 2)}</pre>
    </details>
  );
}
