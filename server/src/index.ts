import { createApp } from "./app.js";
import { loadDemoAccounts } from "./auth/demo.js";
import { loadCatalogue } from "./catalogue/load.js";
import { loadConfig } from "./config.js";
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/pool.js";
import { createModel } from "./genie/model.js";
import { createSpeaker } from "./genie/voice.js";

/** Time for replies in progress to finish. Render stops the process after 30 seconds. */
const SHUTDOWN_MS = 20_000;

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await migrate(db);
const loaded = await loadCatalogue(db);
console.log(`Catalogue: ${loaded.restaurants} restaurants, ${loaded.dishes} dishes`);
await loadDemoAccounts(db);

const model = createModel(config);
console.log(model ? `Genie uses ${config.GENIE_MODEL}` : `Genie is off: no API key for ${config.GENIE_MODEL}`);

const server = createApp(db, config, model, createSpeaker(config)).listen(config.PORT, (error) => {
  if (error) throw error;
  console.log(`Twiggy server listening on port ${config.PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => void db.end());
    // Live tracking stays open for as long as the page does, so it is cut off after a while.
    setTimeout(() => server.closeAllConnections(), SHUTDOWN_MS).unref();
  });
}
