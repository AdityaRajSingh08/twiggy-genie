import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { localPostgres } from "./postgres.js";

// "npm run db": starts the local database and keeps it running until Ctrl+C.
const dataDir = fileURLToPath(new URL("../.pgdata", import.meta.url));
const isNew = !existsSync(dataDir);
const postgres = localPostgres({ dataDir, port: 5433, keepData: true });

if (isNew) await postgres.initialise();
await postgres.start();
if (isNew) await postgres.createDatabase("twiggy");
console.log("Local Postgres is ready on port 5433. Press Ctrl+C to stop.");
setInterval(() => {}, 60_000);
