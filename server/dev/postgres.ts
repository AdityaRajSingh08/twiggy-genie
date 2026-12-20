import EmbeddedPostgres from "embedded-postgres";

/** Real Postgres for development and tests, so nobody needs Docker. Never used on the live site. */
export function localPostgres(options: { dataDir: string; port: number; keepData: boolean }) {
  return new EmbeddedPostgres({
    databaseDir: options.dataDir,
    port: options.port,
    user: "twiggy",
    password: "twiggy_local",
    persistent: options.keepData,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=localhost"],
    onLog: () => {},
  });
}
