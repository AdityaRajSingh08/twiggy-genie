import { streamText, type LanguageModel } from "ai";
import type { Config } from "../config.js";
import { AppError } from "../http/errors.js";

const TRANSCRIBE = `This is one person talking to Genie, a food ordering assistant in India. Write down exactly what they say.
- An English sentence stays the same English sentence, word for word. Never turn it into Hindi.
- Hindi and mixed speech: the same words in Latin letters, as in "mujhe mutton biryani khani hai".
- Amounts, quantities and minutes as digits: "300 ke andar", "2 plate".
- Expect names of Indian dishes and restaurants, and the name Genie.
- Keep unfinished sentences unfinished. Never add, answer, translate or tidy up anything.
- If nobody clearly speaks, write only: NOTHING`;

/** Turns a recording into text. Gemini hears mixed Hindi and English far better than browsers do. */
export async function transcribe(model: LanguageModel, wav: Uint8Array): Promise<string> {
  let failure: unknown;
  const { text } = streamText({
    model,
    temperature: 0,
    maxRetries: 0,
    messages: [{ role: "user", content: [{ type: "text", text: TRANSCRIBE }, { type: "file", data: wav, mediaType: "audio/wav" }] }],
    onError: ({ error }) => void (failure = error),
  });
  try {
    const heard = (await text).trim().slice(0, 2000);
    if (failure) throw failure;
    return /^NOTHING\W*$/i.test(heard) ? "" : heard;
  } catch (error) {
    console.error("Listening failed:", error instanceof Error ? error.message.slice(0, 200) : "unknown error");
    throw new AppError(503, "LISTENING_FAILED", "I could not hear that properly. Please try again, or type it.");
  }
}

/** Speaks a text. Null if no natural voice is free now, and the browser should use its own. */
export type Speaker = (text: string) => Promise<Buffer | null>;

const VOICE = "Puck";
const STYLE = "Say this the way a warm, playful young Indian friend talks: relaxed, smiling, natural pace, never like an announcement";
/** These models read the style aloud as if it were part of the reply, so they get only the reply. */
const READS_STYLE_ALOUD = /^gemini-3\.8-/;
const SPEAK_WITHIN_MS = 9_000;
const MINUTE = 60_000;

/**
 * The free tier allows only a few clips a day for each speech model, so several models take turns.
 * They share one voice, so the change is hard to notice.
 */
export function createSpeaker(config: Pick<Config, "GEMINI_API_KEY" | "VOICE_MODEL">): Speaker | null {
  const { GEMINI_API_KEY: key } = config;
  const models = config.VOICE_MODEL.split(",").map((name) => name.trim()).filter(Boolean);
  if (!key || !models.length) return null;
  const restingUntil = new Map<string, number>();

  return async (text) => {
    const deadline = AbortSignal.timeout(SPEAK_WITHIN_MS);
    for (const model of models) {
      if ((restingUntil.get(model) ?? 0) > Date.now() || deadline.aborted) continue;
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
          signal: deadline,
          body: JSON.stringify({
            contents: [{ parts: [{ text: READS_STYLE_ALOUD.test(model) ? text : `${STYLE}: ${text}` }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
            },
          }),
        });
        const body: any = await res.json();
        const audio = body.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData)?.inlineData;
        if (audio) return toWav(Buffer.from(audio.data, "base64"), audio.mimeType);
        const wholeDay = JSON.stringify(body.error?.details ?? "").includes("PerDay");
        restingUntil.set(model, Date.now() + (wholeDay ? 60 : 1) * MINUTE);
        console.warn(`${model} has no voice for ${wholeDay ? "an hour" : "a minute"}: status ${res.status}`);
      } catch {
        if (!deadline.aborted) restingUntil.set(model, Date.now() + MINUTE);
      }
    }
    return null;
  };
}

/** Some models return bare samples, which browsers cannot play without a header. */
export function toWav(audio: Buffer, mimeType: string): Buffer {
  if (audio.subarray(0, 4).toString("latin1") === "RIFF") return audio;
  const rate = Number(/rate=(\d+)/.exec(mimeType)?.[1] ?? 24_000);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + audio.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // One channel
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(audio.length, 40);
  return Buffer.concat([header, audio]);
}
