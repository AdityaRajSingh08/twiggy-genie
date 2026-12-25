import { isToolUIPart, getToolName, type UIMessage } from "ai";

const AMOUNT = String.raw`(₹|\brs\.?|\binr)?\s*(\d[\d,]*(?:\.\d+)?)(?!\.?\d)(k\b)?\s*(rs\b\.?|rupees?\b|rupaye\b|bucks\b|/-|रुपये|रुपए|रुपया|रूपये)?`;
/** "under 30 minutes" is not money, and "under 300 each" is not a limit on the total. */
const NOT_A_TOTAL = String.raw`(?!\s*(?:rs\b\.?|rupees?\b|rupaye\b|bucks\b|/-)?\s*-?\s*(?:m|mins?|minutes?|h|hrs?|hours?|kms?|met(?:er|re)s?|k?cals?|calories|g|gms?|grams?|people|persons?|stars?|am|pm|baje|each|per|apiece|items?|dishes|plates?)\b|\s*%)`;
const BEFORE = String.raw`\b(?:under|below|less than|cheaper than|within|up ?to|at most|no more than|not more than|max(?:imum)?(?: of)?|(?:budget|limit)(?: is| of| to|:)?(?: now)?)\s*`;
const AFTER = String.raw`\s*(?:max\b|or less\b|or under\b|tak\b|ke andar\b|ke under\b|se kam\b|से कम|तक|के अंदर|के अन्दर|से नीचे)`;
const LIMIT = new RegExp(`${BEFORE}${AMOUNT}${NOT_A_TOTAL}|${AMOUNT}${AFTER}`, "giu");
const NO_LIMIT =
  /\b(no (price |budget )?limit|any price|(forget|ignore|remove|drop) (the |my |that )?(price |budget )?(limit|budget)|(price|budget|cost) (doesn['’]?t|does not) matter)\b/iu;

/** The limit in one message: rupees, null if the user lifts it, or undefined if the message has none. */
export function limitIn(text: string): number | null | undefined {
  let limit: number | null | undefined = NO_LIMIT.test(text) ? null : undefined;
  for (const m of text.matchAll(LIMIT)) {
    const [sign, digits, k, word] = m[2] ? m.slice(1, 5) : m.slice(5, 9);
    const rupees = Number(digits!.replaceAll(",", "")) * (k ? 1000 : 1);
    // "up to 2" is more likely a quantity than a price.
    if (rupees >= 50 || (rupees > 0 && (sign || word))) limit = rupees;
  }
  return limit;
}

const FILLER = String.raw`(?:ok|okay|yes|yeah|sure|fine|haan?|han|theek hai|thik hai|chalo|achha?|let's say|say|make it|raise it to|go to|go up to|maybe|around|till|हाँ|हां|ठीक है|चलो)`;
const ONLY_AMOUNT = new RegExp(`^\\W*(?:${FILLER}[\\s,.!]+)*${AMOUNT}(?:\\s*(?:is fine|is ok|is okay|works|kar do|kardo|chalega|please|कर दो|चलेगा))?[\\s.!।]*$`, "iu");

/** "200" or "okay, 200 rupees": the answer to "up to how much?". Undefined for anything else. */
export function amountIn(text: string): number | undefined {
  const m = ONLY_AMOUNT.exec(text);
  const rupees = m ? Number(m[2]!.replaceAll(",", "")) * (m[3] ? 1000 : 1) : 0;
  return rupees >= 50 ? rupees : undefined;
}

const textOf = (message: UIMessage) => message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ");
const placedOrder = (message: UIMessage) =>
  message.parts.some(
    (p) =>
      isToolUIPart(p) && p.state === "output-available" && getToolName(p) === "place_order" &&
      (p.output as { structuredContent?: { status?: string } }).structuredContent?.status === "placed",
  );

/** The newest limit the user stated for the current order. It ends when an order is placed. */
export function statedLimit(messages: readonly UIMessage[]): number | null {
  let limit: number | null = null;
  for (const message of messages) {
    if (message.role === "user") {
      const text = textOf(message);
      const stated: number | null | undefined = limitIn(text);
      // Without a limit so far, a bare number is not about money.
      const said: number | null | undefined = stated === undefined && limit !== null ? amountIn(text) : stated;
      if (said !== undefined) limit = said;
    } else if (placedOrder(message)) limit = null;
  }
  return limit;
}
