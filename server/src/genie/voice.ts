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

export interface Speech {
  /** Samples a second. The sound is 16-bit, one channel. */
  rate: number;
  sound: AsyncIterable<Buffer>;
}
/** Speaks a text. Null if no natural voice is free now, and the browser should use its own. */
export type Speaker = (text: string) => Promise<Speech | null>;

const VOICE = "Puck";
const STYLE = "Say this the way a warm, playful young Indian friend talks: relaxed, smiling, natural pace, never like an announcement";
/** These models read the style aloud as if it were part of the reply, so they get only the reply. */
const READS_STYLE_ALOUD = /^gemini-3\.8-/;
const MODEL_STARTS_WITHIN_MS = 3_000;
const ALL_WITHIN_MS = 5_000;
const LONGEST_MS = 60_000;
const MINUTE = 60_000;

/**
 * The sound is passed on while it is still being made, so Genie starts within about two seconds.
 * The free tier allows only a few clips a day for each speech model, so several models take turns.
 * They share one voice, so the change is hard to notice.
 */
export function createSpeaker(config: Pick<Config, "GEMINI_API_KEY" | "VOICE_MODEL">): Speaker | null {
  const { GEMINI_API_KEY: key } = config;
  const models = config.VOICE_MODEL.split(",").map((name) => name.trim()).filter(Boolean);
  if (!key || !models.length) return null;
  const restingUntil = new Map<string, number>();
  const rest = (model: string, minutes: number, reason: string) => {
    restingUntil.set(model, Date.now() + minutes * MINUTE);
    console.warn(`${model} has no voice for ${minutes === 1 ? "a minute" : "an hour"}: ${reason}`);
  };

  return async (text) => {
    const startedAt = Date.now();
    for (const model of models) {
      const left = ALL_WITHIN_MS - (Date.now() - startedAt);
      if (left < 500 || (restingUntil.get(model) ?? 0) > Date.now()) continue;
      const slow = new AbortController();
      const timer = setTimeout(() => slow.abort(), Math.min(left, MODEL_STARTS_WITHIN_MS));
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
          method: "POST",
          headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
          signal: AbortSignal.any([slow.signal, AbortSignal.timeout(LONGEST_MS)]),
          body: JSON.stringify({
            contents: [{ parts: [{ text: READS_STYLE_ALOUD.test(model) ? text : `${STYLE}: ${text}` }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
            },
          }),
        });
        if (!res.ok || !res.body) {
          rest(model, (await res.text()).includes("PerDay") ? 60 : 1, `status ${res.status}`);
          continue;
        }
        const pieces = soundIn(res.body);
        const first = await pieces.next();
        if (first.done) rest(model, 1, "it sent no sound");
        else return { rate: first.value.rate, sound: startingWith(first.value.samples, pieces) };
      } catch (error) {
        rest(model, 1, slow.signal.aborted ? "too slow to start" : error instanceof Error ? error.message.slice(0, 200) : "unknown error");
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  };
}

interface Piece { rate: number; samples: Buffer }

/** The pieces of sound in Google's event stream. */
export async function* soundIn(body: AsyncIterable<Uint8Array>): AsyncGenerator<Piece> {
  const decoder = new TextDecoder();
  let text = "";
  for await (const bytes of body) {
    text += decoder.decode(bytes, { stream: true });
    const lines = text.split(/\r?\n/);
    text = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const event: any = JSON.parse(line.slice(5));
      for (const { inlineData } of event.candidates?.[0]?.content?.parts ?? []) {
        if (!inlineData?.data) continue;
        const sound = Buffer.from(inlineData.data, "base64");
        const isFile = sound.subarray(0, 4).toString("latin1") === "RIFF";
        yield {
          rate: isFile ? sound.readUInt32LE(24) : Number(/rate=(\d+)/.exec(inlineData.mimeType ?? "")?.[1] ?? 24_000),
          samples: isFile ? sound.subarray(44) : sound,
        };
      }
    }
  }
}

async function* startingWith(first: Buffer, others: AsyncGenerator<Piece>): AsyncGenerator<Buffer> {
  try {
    yield first;
    for await (const { samples } of others) yield samples;
  } finally {
    await others.return(undefined); // Stops Google's stream too, if the user interrupts.
  }
}
