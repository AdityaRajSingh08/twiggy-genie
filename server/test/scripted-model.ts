import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

type Call = { tool: string; input: object | (() => Promise<object>) };
export type Step = { say: string } | Call | { together: Call[] };

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

/** A model that follows a script, so we can make it behave badly on purpose. */
export function scripted(steps: Step[], delay = 0) {
  const seen: { tools: string[]; prompt: string; forced?: string }[] = [];
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt, tools, toolChoice }) => {
      seen.push({ tools: (tools ?? []).map((t) => t.name).sort(), prompt: JSON.stringify(prompt), ...(toolChoice?.type === "tool" ? { forced: toolChoice.toolName } : {}) });
      const step = steps[seen.length - 1];
      if (!step) throw new Error("The script has no more steps");
      const id = `text-${Math.random()}`;
      const chunks: any[] = [];
      if ("say" in step) {
        chunks.push({ type: "text-start", id }, { type: "text-delta", id, delta: step.say }, { type: "text-end", id });
      } else {
        for (const { tool, input } of "together" in step ? step.together : [step]) {
          chunks.push({
            type: "tool-call", toolCallId: `call-${Math.random()}`, toolName: tool,
            input: JSON.stringify(typeof input === "function" ? await input() : input),
          });
        }
      }
      chunks.push({ type: "finish", finishReason: { unified: "say" in step ? "stop" : "tool-calls", raw: undefined }, usage });
      return { stream: simulateReadableStream({ chunks, initialDelayInMs: delay, chunkDelayInMs: delay }) };
    },
  });
  return { model, seen };
}
