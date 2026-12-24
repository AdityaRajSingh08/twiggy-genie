/** A pause this long means the user has finished. Shorter ones are just thinking. */
const PAUSE_MS = 2_000;
const NOTHING_SAID_MS = 8_000;
const LONGEST_MS = 30_000;

/** Decides when the user has finished, from the loudness over time. Background noise raises the bar. */
export function pauseDetector(startedAt: number) {
  let noise = 0.01;
  let lastSound: number | null = null;
  let loudSince: number | null = null;
  return (loudness: number, now: number): "listening" | "finished" | "nothing said" => {
    const loud = loudness > Math.max(0.012, noise * 2.5);
    if (loud) {
      loudSince ??= now;
      if (now - loudSince >= 80) lastSound = now; // A click or a knock is shorter than a word.
    } else {
      loudSince = null;
      noise = noise * 0.98 + loudness * 0.02;
    }
    if (now - startedAt >= LONGEST_MS) return lastSound === null ? "nothing said" : "finished";
    if (lastSound === null) return now - startedAt >= NOTHING_SAID_MS ? "nothing said" : "listening";
    return now - lastSound >= PAUSE_MS ? "finished" : "listening";
  };
}
