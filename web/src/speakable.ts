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

/** The reply in sentences. A dot inside a number or a name does not end one. */
export const sentencesOf = (text: string): string[] => speakable(text).split(/(?<=[.!?।])\s+/u).filter(Boolean);
