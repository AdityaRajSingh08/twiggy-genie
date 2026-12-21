import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";
import type { Config } from "../config.js";

/** Picks the model from GENIE_MODEL, such as "google/gemini-3.8-flash". Null if its key is missing. */
export function createModel(config: Pick<Config, "GENIE_MODEL" | "GEMINI_API_KEY" | "GROQ_API_KEY">): LanguageModel | null {
  const [provider, ...rest] = config.GENIE_MODEL.split("/");
  const name = rest.join("/");
  if (provider === "google") {
    return config.GEMINI_API_KEY ? createGoogleGenerativeAI({ apiKey: config.GEMINI_API_KEY })(name) : null;
  }
  if (provider === "groq") {
    return config.GROQ_API_KEY ? createGroq({ apiKey: config.GROQ_API_KEY })(name) : null;
  }
  throw new Error(`GENIE_MODEL must start with "google/" or "groq/", not "${provider}"`);
}
