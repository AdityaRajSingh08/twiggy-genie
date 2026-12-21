import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";
import type { Config } from "../config.js";

type Model = Exclude<LanguageModel, string> & { specificationVersion: "v4" };

const START_TIMEOUT_MS = 12_000;
const REST_MS = 60_000;

/**
 * Tries each model in turn until one starts to answer. One that is busy, over its limit or silent
 * is then left alone for a minute, so later replies do not wait for it again.
 */
export function withBackups(models: readonly Model[], startTimeout = START_TIMEOUT_MS): Model {
  const [first] = models;
  if (!first) throw new Error("At least one model is needed");
  if (models.length === 1) return first;
  const restingUntil = new Map<Model, number>();
  return {
    specificationVersion: "v4",
    provider: "backups",
    modelId: models.map((m) => m.modelId).join(","),
    supportedUrls: {},
    doGenerate: (options) => first.doGenerate(options),
    doStream: async (options) => {
      const ready = models.filter((m) => (restingUntil.get(m) ?? 0) <= Date.now());
      let failure: unknown;
      for (const model of ready.length ? ready : models) {
        // Only the wait for the first sign of life is limited, not the whole answer.
        const silent = new AbortController();
        const timer = setTimeout(() => silent.abort(new Error("No answer in time")), startTimeout);
        const abortSignal = options.abortSignal ? AbortSignal.any([options.abortSignal, silent.signal]) : silent.signal;
        try {
          return await model.doStream({ ...options, abortSignal });
        } catch (error) {
          if (options.abortSignal?.aborted) throw error;
          failure = error;
          restingUntil.set(model, Date.now() + REST_MS);
          console.warn(`${model.modelId} did not answer:`, error instanceof Error ? error.message.slice(0, 200) : "unknown error");
        } finally {
          clearTimeout(timer);
        }
      }
      throw failure;
    },
  };
}

/** The models in GENIE_MODEL, such as "google/gemini-3.5-flash-lite", that have a key. Null if none has. */
export function createModel(config: Pick<Config, "GENIE_MODEL" | "GEMINI_API_KEY" | "GROQ_API_KEY">): LanguageModel | null {
  const models = config.GENIE_MODEL.split(",").flatMap((entry): Model[] => {
    const [provider, ...rest] = entry.trim().split("/");
    const name = rest.join("/");
    if (provider === "google") {
      return config.GEMINI_API_KEY ? [createGoogleGenerativeAI({ apiKey: config.GEMINI_API_KEY })(name)] : [];
    }
    if (provider === "groq") {
      return config.GROQ_API_KEY ? [createGroq({ apiKey: config.GROQ_API_KEY })(name)] : [];
    }
    throw new Error(`GENIE_MODEL entries must start with "google/" or "groq/", not "${provider}"`);
  });
  return models.length ? withBackups(models) : null;
}
