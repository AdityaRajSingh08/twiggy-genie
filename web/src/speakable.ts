/** A reply as it should sound: no formatting, no order ids, and prices as words. */
export function speakable(text: string): string {
  const rupees = /\p{Script=Devanagari}/u.test(text) ? "रुपये" : "rupees";
  return text
    .replace(/\(?\s*(?:order id:?\s*)?`?\bord_\w+`?\s*\)?/gi, " ")
    .replace(/₹\s*(\d[\d,]*)/g, (_, amount: string) => `${amount.replaceAll(",", "")} ${rupees}`)
    .replace(/^\s*(?:[-*•]|\d+\.)\s+/gm, "")
    .replace(/[*_`#]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s*\n+\s*/g, ". ")
    .replace(/([.!?:,])\s*\./g, "$1")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .trim();
}

/** The part of a reply that has been said, cut between words. `said` goes from 0 to 1. */
export function saidSoFar(text: string, said: number): string {
  if (said >= 1) return text;
  const words = text.match(/\S+\s*/g) ?? [];
  const part = words.slice(0, Math.ceil(words.length * said)).join("").trimEnd();
  return (part.split("**").length - 1) % 2 ? `${part}**` : part; // Bold text that is not finished yet.
}

/** The reply in sentences. A dot inside a number or a name does not end one. */
export const sentencesOf = (text: string): string[] => speakable(text).split(/(?<=[.!?।])\s+/u).filter(Boolean);
