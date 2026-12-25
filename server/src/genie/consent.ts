import { isToolUIPart, getToolName, type UIMessage } from "ai";

const YES =
  /\b(yes|yeah|yep|yup|ya|ok|okay|sure|confirm(ed)?|go ahead|proceed|place|order|do it|book|perfect|great|good|fine|done|please|haa?n?|haanji|ji|theek|thik|sahi|pakka|chalo|bilkul|kar ?(do|de|dijiye)|krdo|mangwa ?(do|lo)|manga ?(do|lo))\b|👍|✅|हाँ|हां|जी|ठीक|कर दो|मंगवा/iu;
const NO =
  /\b(no|nope|not|don'?t|do not|never|stop|wait|cancel|hold on|later|nahi+n?|nai|mat|ruko?|rehne)\b|नहीं|मत|रुको/iu;
/** A choice or a change, not a yes: "ok the first one", "haan, ek kam kar do", "2 kar do". */
const EDIT =
  /\b(first|second|third|other|another|instead|add|remove|swap|replace|change|make it|less|more|extra|only|double|pehl[aei]|d(oo|u)sr[aei]|teesr[aei]|kam|zyada|jyada|aur|hata ?(do|de|o)?|badal|ek|teen|char|paanch)\b|\d|कम|ज़्यादा|ज्यादा|और|हटा|बदल|पहल|दूसर|तीसर|एक|तीन|चार/iu;

/**
 * Whether a reply could be a yes. This only decides if ordering is possible at all: the model
 * still judges the meaning. A wrong "no" here just means the user is asked once more.
 */
export function couldBeYes(reply: string): boolean {
  return YES.test(reply) && !NO.test(reply) && !EDIT.test(reply);
}

/**
 * The confirmation id the user has just been shown, taken from the last assistant message.
 * An id created later, in the current turn, is never returned, because the user has not seen it.
 */
export function shownConfirmationId(history: readonly UIMessage[]): string | null {
  const last = history.at(-1);
  if (last?.role !== "assistant") return null;
  let id: string | null = null;
  for (const part of last.parts) {
    if (!isToolUIPart(part) || part.state !== "output-available") continue;
    if (!["preview_order", "place_order"].includes(getToolName(part))) continue;
    const result = part.output as { isError?: boolean; structuredContent?: { confirmation_id?: string } };
    id = result.isError ? id : (result.structuredContent?.confirmation_id ?? null);
  }
  return id;
}
