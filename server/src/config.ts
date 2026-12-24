import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(4000),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  AUTH_RATE_LIMIT: z.coerce.number().int().positive().default(20),
  EVAL_RATE_LIMIT: z.coerce.number().int().positive().default(60),
  CHAT_RATE_LIMIT: z.coerce.number().int().positive().default(20),
  GENIE_MODEL: z.string().default("google/gemini-3.5-flash-lite,google/gemini-3.1-flash-lite"),
  /** Gemini speech models that take turns, because the free tier allows few clips a day for each. */
  VOICE_MODEL: z
    .string()
    .default("gemini-4-live,gemini-3.8-live,gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts,gemini-3.1-flash-tts-preview"),
  GEMINI_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
});

export type Config = z.infer<typeof schema>;

/** Reads settings once at startup, so a missing value fails early with a clear message. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
