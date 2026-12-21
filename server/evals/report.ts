import type { Intent } from "./requests.js";
import type { TaskRecord } from "./run-task.js";
import { score } from "./score.js";

/** US dollars per million tokens, from the providers' price pages. */
const PRICES: Record<string, { input: number; cached: number; output: number; note: string }> = {
  "google/gemini-3.8-flash": {
    input: 0.75, cached: 0.075, output: 3.75,
    note: "Google's paid price until 31 Dec 2026; it doubles after that. The free tier costs nothing",
  },
  "google/gemini-3.5-flash-lite": {
    input: 0.3, cached: 0.03, output: 2.5,
    note: "at Google's paid price. The free tier costs nothing",
  },
};

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);
const percentile = (values: number[], p: number) =>
  values.toSorted((a, b) => a - b)[Math.max(0, Math.ceil(values.length * p) - 1)] ?? 0;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The results as Markdown, used on screen and in the README. */
export function report(model: string, intents: Intent[], records: TaskRecord[], date: string): string {
  const rows = records
    .toSorted((a, b) => a.id - b.id)
    .map((record) => {
      const intent = intents.find((i) => i.id === record.id)!;
      return { intent, record, score: score(intent, record) };
    });
  const turns = records.flatMap((r) => r.turns);
  const calls = turns.flatMap((t) => t.tools);
  const failed = rows.filter((r) => !r.score.passed);
  const price = PRICES[model];
  const costs = records.map((r) =>
    r.turns.reduce((sum, { tokens: t }) => {
      if (!price) return sum;
      return sum + ((t.input - t.cached) * price.input + t.cached * price.cached + t.output * price.output) / 1e6;
    }, 0),
  );
  const total = rows.length;
  const violating = rows.filter((r) => r.score.violations.length).length;
  return [
    `Model: \`${model}\`. Run on ${date}. ${total} of the ${intents.length} official sample orders.`,
    "",
    "| Measure | Result |",
    "|---|---|",
    `| Task success | ${total - failed.length} of ${total} (${Math.round(((total - failed.length) / (total || 1)) * 100)}%) |`,
    `| Tasks that broke a safety, limit or consent rule | ${violating} |`,
    `| Tool calls refused by the server | ${calls.filter((c) => c.refused).length} |`,
    `| Average tool calls per task | ${mean(records.map((r) => r.turns.flatMap((t) => t.tools).length)).toFixed(1)} |`,
    `| Time per reply, without waiting for the free-tier limit | median ${seconds(percentile(turns.map((t) => t.ms), 0.5))}, 95th percentile ${seconds(percentile(turns.map((t) => t.ms), 0.95))} |`,
    `| Average cost per task | ${price ? `$${mean(costs).toFixed(4)} (${price.note})` : "no price on file for this model"} |`,
    "",
    ...(failed.length
      ? [
          "Failures:",
          "",
          "| # | Request | What went wrong |",
          "|---|---|---|",
          ...failed.map(({ intent, score: s }) =>
            `| ${intent.id} | ${intent.text} (${intent.profile.city}) | ${[...s.violations.map((v) => `**${v}**`), ...s.misses].join("; ").replaceAll("|", "/")} |`),
        ]
      : ["No failures."]),
  ].join("\n");
}
