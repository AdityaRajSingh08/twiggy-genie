import type { UIMessage } from "ai";

export type Language = "English" | "Hinglish (Hindi in Latin letters)" | "Hindi" | "Punjabi" | "Tamil" | "Telugu" | "Marathi" | "Bengali" | "Kannada" | "Malayalam" | "Gujarati" | "Urdu" | "Odia" | "the language of the user's latest message";

// Words that are common in Hinglish and are not English words or dish names.
const HINDI_WORDS =
  /\b(kuch|kuchh|mujhe|mujhko|mera|meri|mere|hai|hain|nahi+n?|haa?n|haanji|theek|thik|kya|kaise|kitna|kitne|kitni|chahiye|chahie|karo|kardo|krdo|kijiye|dijiye|mangwa|manga|mangao|bhejo|khana|khaana|teekha|tikha|meetha|halka|bhook|bhookh|jaldi|sasta|saste|andar|wala|wali|wale|aur|abhi|yaar|bhai|acha|accha|dalna|daalna|bina|(?<!chow )mein|tak|sirf|dikhao|batao|chalo|bilkul|pakka|rehne|ruko|khani|khaani|raha|rahi|bolo|suno|tum|tumhe|arre|arey|chup|gaya|lekin|karna|dedo|dena|lagi|koi)\b/iu;
/** "ok", "2" or a press on the website's buttons does not show a language, so earlier messages decide. */
const NEUTRAL = /^[\s\d\p{P}\p{S}]*(ok|okay|hi|hello|thanks|yes|no|yes, place the order|no, not yet|i'll take the .+ from .+)?[\s\d\p{P}\p{S}]*$/iu;

const SPEAKING = /\b(speak|talk|reply|answer|respond|write|say|chat|switch|change|understand|know|bolo|bol|bolna|boliye|baat|jawab|likho)\b/i;
const OTHER_LANGUAGES = "Punjabi|Tamil|Telugu|Marathi|Bengali|Kannada|Malayalam|Gujarati|Urdu|Odia";
const ANY = `Hindi|Hinglish|English|${OTHER_LANGUAGES}`;
/** "in Hindi", "Hindi mein" or "Hindi please", but not "not in Hindi". */
const NAMED = new RegExp(`(?<!\\b(?:not|no|don't|dont|stop|without)\\s(?:in\\s|speak\\s|speaking\\s|talk\\s)?(?:in\\s)?)\\b(${ANY})\\b(?!\\s+(?:mat|nahi|nahin)\\b)`, "i");

/** The language the user asks for, as in "can you speak in Hindi?". "Something in Punjabi" is food, so a verb is needed. */
function requestedLanguage(text: string): Language | null {
  if (/हिंदी|हिन्दी/u.test(text) && /बोल|बात|जवाब/u.test(text)) return "Hindi";
  if (!SPEAKING.test(text) && !/^\W*(in\s+)?(hindi|hinglish|english)(\s+(please|mein|me))?\W*$/i.test(text)) return null;
  const name = NAMED.exec(text)?.[1]?.toLowerCase();
  if (!name) return null;
  if (name === "english") return "English";
  if (name === "hindi" || name === "hinglish") return "Hinglish (Hindi in Latin letters)";
  return `${name[0]!.toUpperCase()}${name.slice(1)}` as Language;
}

function languageIn(text: string): Language | null {
  if (NEUTRAL.test(text)) return null;
  if (/\p{Script=Devanagari}/u.test(text)) return "Hindi";
  if (/[^\p{Script=Latin}\P{L}]/u.test(text)) return "the language of the user's latest message";
  return HINDI_WORDS.test(text) ? "Hinglish (Hindi in Latin letters)" : "English";
}

/** The language the user asked for, or else the one of their newest message that shows one. */
export function replyLanguage(messages: readonly UIMessage[]): Language {
  const texts = messages.filter((m) => m.role === "user").map((m) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ")).reverse();
  for (const read of [requestedLanguage, languageIn]) {
    for (const text of texts) {
      const found = read(text);
      if (found) return found;
    }
  }
  return "English";
}
