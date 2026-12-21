import { createApp } from "./app.js";
import { loadCatalogue } from "./catalogue/load.js";
import { loadConfig } from "./config.js";
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/pool.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await migrate(db);
const loaded = await loadCatalogue(db);
console.log(`Catalogue: ${loaded.restaurants} restaurants, ${loaded.dishes} dishes`);

const server = createApp(db, config).listen(config.PORT, (error) => {
  if (error) throw error;
  console.log(`Twiggy server listening on port ${config.PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => server.close(() => void db.end()));
}
