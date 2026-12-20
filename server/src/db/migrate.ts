import { readdir, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { loadConfig } from "../config.js";
import { createPool, withTransaction, type Db } from "./pool.js";

const MIGRATIONS = new URL("../../migrations/", import.meta.url);

/** Applies new .sql files in name order. Each file runs once. */
export async function migrate(db: Db): Promise<string[]> {
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort();
  return withTransaction(db, async (tx) => {
    // Stops two servers that start together from migrating at the same time.
    await tx.query("SELECT pg_advisory_xact_lock(724001)");
    await tx.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const { rows } = await tx.query<{ name: string }>("SELECT name FROM schema_migrations");
    const done = new Set(rows.map((r) => r.name));
    const applied: string[] = [];
    for (const file of files) {
      if (done.has(file)) continue;
      await tx.query(await readFile(new URL(file, MIGRATIONS), "utf8"));
      await tx.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      applied.push(file);
    }
    return applied;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = createPool(loadConfig().DATABASE_URL);
  try {
    const applied = await migrate(db);
    console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
  } finally {
    await db.end();
  }
}
