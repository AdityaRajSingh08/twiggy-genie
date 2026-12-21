import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

export type Step = { say: string } | { tool: string; input: object | (() => Promise<object>) };

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

/** A model that follows a script, so we can make it behave badly on purpose. */
export function scripted(steps: Step[], delay = 0) {
  const seen: { tools: string[]; prompt: string }[] = [];
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt, tools }) => {
      seen.push({ tools: (tools ?? []).map((t) => t.name).sort(), prompt: JSON.stringify(prompt) });
      const step = steps[seen.length - 1];
      if (!step) throw new Error("The script has no more steps");
      const id = `call-${Math.random()}`;
      const chunks: any[] =
        "say" in step
          ? [{ type: "text-start", id }, { type: "text-delta", id, delta: step.say }, { type: "text-end", id }]
          : [{
              type: "tool-call", toolCallId: id, toolName: step.tool,
              input: JSON.stringify(typeof step.input === "function" ? await step.input() : step.input),
            }];
      chunks.push({ type: "finish", finishReason: { unified: "say" in step ? "stop" : "tool-calls", raw: undefined }, usage });
      return { stream: simulateReadableStream({ chunks, initialDelayInMs: delay, chunkDelayInMs: delay }) };
    },
  });
  return { model, seen };
}
