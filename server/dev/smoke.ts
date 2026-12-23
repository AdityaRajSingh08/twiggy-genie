import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

// "npm run smoke -- https://the-site": checks a running copy from outside, as the contest's tests would.
// It creates one throwaway test user and one order, which it cancels. It uses no AI model.
const site = new URL(process.argv[2] ?? "http://localhost:4000");
let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${JSON.stringify(detail)}`}`);
}
const get = (path: string) => fetch(new URL(path, site), { signal: AbortSignal.timeout(90_000) });

const startedAt = Date.now();
check("server is up", (await get("/live")).ok);
console.log(`     first answer after ${Date.now() - startedAt} ms`);
check("database is up", (await get("/health")).ok);
const page = await get("/");
check("website is served", page.ok && (await page.text()).includes('id="root"'), page.status);
const script = /src="(\/assets\/[^"]+)"/.exec(await (await get("/")).text())?.[1];
check("website script is served", !!script && (await get(script)).ok, script);
check("MCP refuses a missing token", (await fetch(new URL("/mcp", site), { method: "POST" })).status === 401);

const res = await fetch(new URL("/api/eval/token", site), {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
});
const { token } = (await res.json()) as { token?: string };
check("test token is issued", res.ok && !!token, res.status);

const client = new Client({ name: "twiggy-smoke", version: "1.0.0" });
await client.connect(
  new StreamableHTTPClientTransport(new URL("/mcp", site), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
);
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const result: any = await client.callTool({ name, arguments: args });
  return result.isError ? { error: result.content[0].text } : result.structuredContent;
};
try {
  check("eight MCP tools", (await client.listTools()).tools.length === 8);
  const found = await call("search_restaurants", { max_price: 400 });
  const dish = found.restaurants?.flatMap((r: any) => r.top_dishes)[0];
  check("search finds safe food", dish?.veg_type === "veg" && !dish.allergens.includes("peanut"), found.error ?? dish);
  await call("add_to_cart", { dish_id: dish?.id });
  check("an invented confirmation id is refused", !!(await call("place_order", { confirmation_id: "cnf_000000000000000000000000" })).error);
  const preview = await call("preview_order");
  check("preview gives a confirmation id", !!preview.confirmation_id, preview);
  const placed = await call("place_order", { confirmation_id: preview.confirmation_id });
  check("order is placed", placed.status === "placed", placed);
  const order_id = placed.order?.order_id;
  check("order can be tracked", (await call("track_order", { order_id })).order_id === order_id);
  check("order can be cancelled", (await call("cancel_order", { order_id })).status === "CANCELLED");
} finally {
  await client.close();
}
console.log(failed ? `${failed} checks failed` : `All checks passed on ${site.origin}`);
process.exitCode = failed ? 1 : 0;
