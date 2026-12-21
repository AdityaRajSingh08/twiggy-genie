import { createHash } from "node:crypto";
import { globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { createModel } from "../src/genie/model.js";
import startTemporaryDatabase from "../test/global-setup.js";
import { paced } from "./pace.js";
import { report } from "./report.js";
import { intents } from "./requests.js";
import { runTask, type TaskRecord } from "./run-task.js";
import { score } from "./score.js";

// "npm run eval": plays the sample orders against the real app and a temporary database.
// Results are saved after every task, so a run stopped by a usage limit continues where it was.
const { values: args } = parseArgs({
  options: {
    ids: { type: "string" }, // Only these, such as "1,5,13"
    rpm: { type: "string", default: "14" }, // Model calls per minute. The free tier allows 15
    fresh: { type: "boolean", default: false }, // Forget earlier results
    report: { type: "boolean", default: false }, // Only score saved results again
  },
});
const MAX_ERRORS_IN_A_ROW = 2;

const here = fileURLToPath(new URL(".", import.meta.url));
const config = loadConfig({ DATABASE_URL: "unused", ...process.env });
// One model at a time, without the backup models, so the numbers belong to exactly one.
const modelName = config.GENIE_MODEL.split(",")[0]!.trim();
const file = `${here}results/${modelName.replaceAll(/[^\w.-]/g, "-")}.json`;

/** Changes whenever the app does, so results from different versions are never mixed. */
const version = createHash("sha256");
for (const path of globSync("src/**/*.ts", { cwd: `${here}..` }).sort()) {
  version.update(readFileSync(`${here}../${path}`, "utf8").replaceAll("\r\n", "\n"));
}
const app = version.digest("hex").slice(0, 12);

interface Saved { model: string; app: string; date: string; records: TaskRecord[] }
const empty: Saved = { model: modelName, app, date: "", records: [] };
function load(): Saved {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return empty;
    throw error;
  }
}

let saved = load();
if (!args.report) {
  if (args.fresh) saved = empty;
  else if (saved.app !== app) {
    throw new Error("The app has changed since the saved results. Use --fresh to start again, or --report to see them.");
  }
  const model = createModel({ ...config, GENIE_MODEL: modelName });
  if (!model) throw new Error(`Add the API key for ${modelName} to server/.env first.`);
  const wanted = args.ids?.split(",").map(Number);
  const done = new Set(saved.records.filter((r) => !r.error).map((r) => r.id));
  const todo = intents.filter((i) => (wanted ? wanted.includes(i.id) : !done.has(i.id)));

  const pace = paced(model, Number(args.rpm));
  const stopDatabase = await startTemporaryDatabase();
  const db = createPool(process.env.TEST_DATABASE_URL!);
  const server = createApp(db, { ...config, AUTH_RATE_LIMIT: 1000, CHAT_RATE_LIMIT: 1000 }, pace.model).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    let errors = 0;
    for (const intent of todo) {
      const record = await runTask(url, intent, pace.takeWaited);
      const records = [...saved.records.filter((r) => r.id !== intent.id), record];
      saved = { ...saved, date: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), records };
      mkdirSync(`${here}results`, { recursive: true });
      writeFileSync(file, `${JSON.stringify(saved, null, 2)}\n`);
      const result = score(intent, record);
      console.log(`${result.passed ? "pass" : "FAIL"} ${intent.id} ${intent.text} ${[...result.violations, ...result.misses].join("; ")}`);
      errors = record.error ? errors + 1 : 0;
      if (errors === MAX_ERRORS_IN_A_ROW) {
        console.error("The model keeps failing, perhaps because of a usage limit. Run the same command later to continue.");
        process.exitCode = 1;
        break;
      }
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.end();
    await stopDatabase();
  }
}

const summary = report(saved.model, intents, saved.records, saved.date);
console.log(`\n${summary}`);
// Only a complete run goes into the README.
if (saved.records.filter((r) => !r.error).length === intents.length) {
  const readme = `${here}../../README.md`;
  const text = readFileSync(readme, "utf8");
  const updated = text.replace(/(<!-- evals:start -->)[\s\S]*(<!-- evals:end -->)/, (_, a, b) => `${a}\n${summary}\n${b}`);
  writeFileSync(readme, updated);
}
