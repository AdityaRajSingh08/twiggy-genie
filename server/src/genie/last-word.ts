import type { TextStreamPart, ToolSet } from "ai";
import type { Language } from "./language.js";

/** The parts of the preview_order and place_order results that matter here. */
type Result = {
  isError?: boolean;
  structuredContent?: { status?: string; confirmation_id?: string; cart?: { total: number }; warnings?: string[]; message?: string };
};
interface Lines { tap: (total: string) => string; ask: (total: string) => string; placed: string; again: string }

const LINES: Partial<Record<Language, Lines>> & { English: Lines } = {
  English: {
    tap: (total) => `It's ready${total}, but not ordered yet. Tap "Yes, place the order" to get it.`,
    ask: (total) => `It's ready${total}, but not ordered yet. Shall I place the order?`,
    placed: "Your order is placed!",
    again: "Sorry, I lost my words there. Can you say that again?",
  },
  "Hinglish (Hindi in Latin letters)": {
    tap: (total) => `Sab ready hai${total}, par abhi order nahi hua. "Yes, place the order" tap kar do.`,
    ask: (total) => `Sab ready hai${total}, par abhi order nahi hua. Order kar doon?`,
    placed: "Order ho gaya!",
    again: "Sorry yaar, main atak gaya. Ek baar phir bolo?",
  },
  Hindi: {
    tap: (total) => `सब रेडी है${total}, पर अभी ऑर्डर नहीं हुआ। "Yes, place the order" टैप कर दो।`,
    ask: (total) => `सब रेडी है${total}, पर अभी ऑर्डर नहीं हुआ। ऑर्डर कर दूँ?`,
    placed: "ऑर्डर हो गया!",
    again: "सॉरी यार, मैं अटक गया। एक बार फिर बोलो?",
  },
};

/**
 * Makes sure a turn never ends in silence. A model sometimes stops without a word after its tool calls, or
 * fails then because of a rate limit. Code then says where the order stands, using the tool's own result.
 */
export function neverSilent(language: Language, spoken: boolean) {
  const lines = LINES[language] ?? LINES.English;
  let result: string | null = null;
  let answered = false;
  const say = (text: string, out: TransformStreamDefaultController<TextStreamPart<ToolSet>>) => {
    const id = "last-word";
    out.enqueue({ type: "text-start", id });
    out.enqueue({ type: "text-delta", id, text });
    out.enqueue({ type: "text-end", id });
    answered = true;
  };
  return new TransformStream<TextStreamPart<ToolSet>, TextStreamPart<ToolSet>>({
    transform(part, out) {
      if (part.type === "text-delta" && part.text.trim()) answered = true;
      if (part.type === "tool-result") {
        answered = false;
        const { isError, structuredContent: about } = part.output as Result;
        if (isError) result = null;
        else if (about?.status === "placed") result = lines.placed;
        else if (about?.confirmation_id) {
          const line = (spoken ? lines.tap : lines.ask)(about.cart ? `, ₹${about.cart.total}` : "");
          result = [...(about.warnings ?? []), about.message, line].filter(Boolean).join(" ");
        }
        else result = null;
      }
      if (part.type === "error") {
        // Without a bill or an order to report, the website shows the error and a "Try again" button.
        if (answered || !result) answered = true;
        else return say(result, out);
      }
      if (part.type === "finish" && !answered) say(result ?? lines.again, out);
      out.enqueue(part);
    },
  });
}
