import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { defaultSettingsMiddleware, wrapLanguageModel, type LanguageModel } from "ai";
import type { Config } from "../config.js";

type Model = Exclude<LanguageModel, string> & { specificationVersion: "v4" };
type StreamOptions = Parameters<Model["doStream"]>[0];
type StreamResult = Awaited<ReturnType<Model["doStream"]>>;

const HEAD_START_MS = 2_500;
const GIVE_UP_MS = 30_000;
const REST_MS = 60_000;

/**
 * Asks the first model, and also the next one if the first fails or stays silent for a moment. The
 * first to start answering is used and the others are stopped. A model that failed or was overtaken
 * is asked last for a minute, but it is still asked if the others fail.
 */
export function withBackups(models: readonly Model[], headStart = HEAD_START_MS): Model {
  const [first] = models;
  if (!first) throw new Error("At least one model is needed");
  if (models.length === 1) return first;
  const restingUntil = new Map<Model, number>();
  const isResting = (model: Model) => (restingUntil.get(model) ?? 0) > Date.now();
  const rest = (model: Model, reason: string) => {
    restingUntil.set(model, Date.now() + REST_MS);
    console.warn(`${model.modelId} rests for a minute: ${reason}`);
  };

  const race = (options: StreamOptions) => new Promise<StreamResult>((resolve, reject) => {
    const queue = [...models].sort((a, b) => Number(isResting(a)) - Number(isResting(b)));
    const running = new Map<Model, AbortController>();
    let done = false;
    let nextTimer: NodeJS.Timeout | undefined;
    const giveUpTimer = setTimeout(() => {
      for (const controller of running.values()) controller.abort(new Error("No answer in time"));
    }, GIVE_UP_MS);
    const finish = () => {
      done = true;
      clearTimeout(nextTimer);
      clearTimeout(giveUpTimer);
    };

    const startNext = () => {
      clearTimeout(nextTimer);
      const model = queue.shift();
      if (!model) return;
      const controller = new AbortController();
      running.set(model, controller);
      nextTimer = setTimeout(startNext, headStart);
      const abortSignal = options.abortSignal ? AbortSignal.any([options.abortSignal, controller.signal]) : controller.signal;
      Promise.resolve(model.doStream({ ...options, abortSignal })).then(
        (result) => {
          running.delete(model);
          if (done) return;
          finish();
          for (const [slower, other] of running) {
            rest(slower, "another model answered first");
            other.abort();
          }
          resolve(result);
        },
        (error) => {
          running.delete(model);
          if (done) return;
          if (options.abortSignal?.aborted) {
            finish();
            return reject(error);
          }
          rest(model, error instanceof Error ? error.message.slice(0, 200) : "unknown error");
          if (queue.length) return startNext();
          if (running.size) return;
          finish();
          reject(error);
        },
      );
    };
    startNext();
  });

  return {
    specificationVersion: "v4",
    provider: "backups",
    modelId: models.map((m) => m.modelId).join(","),
    supportedUrls: {},
    doGenerate: (options) => first.doGenerate(options),
    doStream: race,
  };
}

/** Ordering food needs little reasoning, and the tools check the rules, so Gemini may answer at once. */
const quick = (model: Model): Model =>
  wrapLanguageModel({
    model,
    middleware: defaultSettingsMiddleware({
      settings: { providerOptions: { google: { thinkingConfig: { thinkingLevel: "minimal" } } } },
    }),
  });

/** The models in GENIE_MODEL, such as "google/gemini-3.5-flash-lite", that have a key. Null if none has. */
export function createModel(config: Pick<Config, "GENIE_MODEL" | "GEMINI_API_KEY" | "GROQ_API_KEY">): LanguageModel | null {
  const models = config.GENIE_MODEL.split(",").flatMap((entry): Model[] => {
    const [provider, ...rest] = entry.trim().split("/");
    const name = rest.join("/");
    if (provider === "google") {
      return config.GEMINI_API_KEY ? [quick(createGoogleGenerativeAI({ apiKey: config.GEMINI_API_KEY })(name))] : [];
    }
    if (provider === "groq") {
      return config.GROQ_API_KEY ? [createGroq({ apiKey: config.GROQ_API_KEY })(name)] : [];
    }
    throw new Error(`GENIE_MODEL entries must start with "google/" or "groq/", not "${provider}"`);
  });
  return models.length ? withBackups(models) : null;
}
