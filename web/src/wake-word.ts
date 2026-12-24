// The speech service often mishears the name, so its usual spellings count too. A greeting is
// required, so that talking about a genie, or about Jenny, does not open the microphone.
const GREETING = "hello|helo|hallo|hey|hay|hi|ok|okay|oye|oi|arre|are|suno|namaste|हेलो|हैलो|हलो|हाय|हे|ओए|ओये|अरे|सुनो|नमस्ते|ओके";
const NAME = "[gjz](?:e|i|a|ee|ea|ei|ie)n{1,2}(?:ie|i|y|ee|ey|ies|is)|jeannie|jeannies|johnny|johnnie|guinea|jean|jeans|gene|genes|genius|journey|जिनी|जीनी|जिन्नी|जेनी|जिनि";
const WAKE = new RegExp(`(?<![\\p{L}\\p{M}])(?:${GREETING})[\\s,.!]+(?:${NAME})(?![\\p{L}\\p{M}])[\\s,.!?।-]*`, "iu");

/** "Hello Genie" heard as a single word. */
const RUN_TOGETHER = /(?<![\p{L}\p{M}])(?:hello?genie|halogen|halogeni)(?![\p{L}\p{M}])[\s,.!?।-]*/iu;

/** What was said after "Hello Genie", or null if nobody called him. */
export function afterWakeWord(heard: string): string | null {
  const match = WAKE.exec(heard) ?? RUN_TOGETHER.exec(heard);
  return match && heard.slice(match.index + match[0].length).trim();
}
