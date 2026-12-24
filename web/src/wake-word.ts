// The speech service often mishears the name, so its usual spellings count too. A greeting is
// required, so that talking about a genie, or about Jenny, does not open the microphone.
const GREETING = "hello|helo|hallo|hey|hay|hi|ok|okay|oye|oi|arre|are|suno|namaste|हेलो|हैलो|हलो|हाय|हे|ओए|ओये|अरे|सुनो|नमस्ते|ओके";
const NAME = "genie|genies|geni|jeannie|jeanie|jini|jinni|jinnie|jinny|jeeni|jeenie|gini|ginni|ginny|ginnie|jenny|jennie|jeni|जिनी|जीनी|जिन्नी|जेनी|जिनि";
const WAKE = new RegExp(`(?<![\\p{L}\\p{M}])(?:${GREETING})[\\s,.!]+(?:${NAME})(?![\\p{L}\\p{M}])[\\s,.!?।-]*`, "iu");

/** What was said after "Hello Genie", or null if nobody called him. */
export function afterWakeWord(heard: string): string | null {
  const match = WAKE.exec(heard);
  return match && heard.slice(match.index + match[0].length).trim();
}
