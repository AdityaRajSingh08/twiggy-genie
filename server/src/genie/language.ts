import type { UIMessage } from "ai";

export type Language = "English" | "Hinglish (Hindi in Latin letters)" | "Hindi" | "the language of the user's latest message";

// Words that are common in Hinglish and are not English words or dish names.
const HINDI_WORDS =
  /\b(kuch|kuchh|mujhe|mujhko|mera|meri|mere|hai|hain|nahi+n?|haa?n|haanji|theek|thik|kya|kaise|kitna|kitne|kitni|chahiye|chahie|karo|kardo|krdo|kijiye|dijiye|mangwa|manga|mangao|bhejo|khana|khaana|teekha|tikha|meetha|halka|bhook|bhookh|jaldi|sasta|saste|andar|wala|wali|wale|aur|abhi|yaar|bhai|acha|accha|dalna|daalna|bina|(?<!chow )mein|tak|sirf|dikhao|batao|chalo|bilkul|pakka|rehne|ruko|khani|khaani|raha|rahi|bolo|suno|tum|tumhe|arre|arey|chup|gaya|lekin|karna|dedo|dena|lagi|koi)\b/iu;
/** "ok", "2" or a press on the website's buttons does not show a language, so earlier messages decide. */
const NEUTRAL = /^[\s\d\p{P}\p{S}]*(ok|okay|hi|hello|thanks|yes|no|yes, place the order|no, not yet|i'll take the .+ from .+)?[\s\d\p{P}\p{S}]*$/iu;

function languageIn(text: string): Language | null {
  if (NEUTRAL.test(text)) return null;
  if (/\p{Script=Devanagari}/u.test(text)) return "Hindi";
  if (/[^\p{Script=Latin}\P{L}]/u.test(text)) return "the language of the user's latest message";
  return HINDI_WORDS.test(text) ? "Hinglish (Hindi in Latin letters)" : "English";
}

/** The language to answer in, from the user's newest message that shows one. */
export function replyLanguage(messages: readonly UIMessage[]): Language {
  for (const message of messages.toReversed()) {
    if (message.role !== "user") continue;
    const found = languageIn(message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" "));
    if (found) return found;
  }
  return "English";
}
