import { setTimeout } from "node:timers/promises";
import { wrapLanguageModel, type LanguageModel } from "ai";

/**
 * Spaces out model calls to stay under a free tier's limit per minute.
 * The time spent waiting is counted, so it can be left out of Genie's reply times.
 */
export function paced(model: LanguageModel, callsPerMinute: number) {
  if (typeof model === "string") throw new Error("Expected a model object");
  let next = 0;
  let waited = 0;
  return {
    model: wrapLanguageModel({
      model: model as Parameters<typeof wrapLanguageModel>[0]["model"],
      middleware: {
        wrapStream: async ({ doStream }) => {
          const wait = Math.max(0, next - Date.now());
          next = Date.now() + wait + 60_000 / callsPerMinute;
          waited += wait;
          await setTimeout(wait);
          return doStream();
        },
      },
    }),
    /** Milliseconds waited since the last time this was asked. */
    takeWaited: () => {
      const total = waited;
      waited = 0;
      return total;
    },
  };
}
