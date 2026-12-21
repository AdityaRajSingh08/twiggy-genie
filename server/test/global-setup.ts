import { mkdtemp } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localPostgres } from "../dev/postgres.js";
import { loadCatalogue } from "../src/catalogue/load.js";
import { migrate } from "../src/db/migrate.js";
import { createPool } from "../src/db/pool.js";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer().once("error", reject);
    probe.listen(0, "localhost", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/** Starts an empty, temporary Postgres for the tests, so development data is never touched. */
export default async function setup() {
  const port = await freePort();
  const dataDir = join(await mkdtemp(join(tmpdir(), "twiggy-test-")), "data");
  const postgres = localPostgres({ dataDir, port, keepData: false });
  await postgres.initialise();
  await postgres.start();

  try {
    await postgres.createDatabase("twiggy_test");
    process.env.TEST_DATABASE_URL = `postgres://twiggy:twiggy_local@localhost:${port}/twiggy_test`;
    const db = createPool(process.env.TEST_DATABASE_URL);
    await migrate(db);
    const secondRun = await migrate(db);
    await loadCatalogue(db);
    await loadCatalogue(db); // Loading twice must be harmless, because it runs on every start.
    await db.end();
    if (secondRun.length) throw new Error("Migrations must run only once");
  } catch (error) {
    await postgres.stop();
    throw error;
  }
  return () => postgres.stop();
}
