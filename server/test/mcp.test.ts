import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client as NewClient, StreamableHTTPClientTransport as NewTransport } from "@modelcontextprotocol/client";
import { Client as OldClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as OldTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, bearer, db, newUser } from "./helpers.js";

const TOOLS = [
  "add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart",
];

let http: Server;
let url: URL;
const open: { close(): Promise<void> }[] = [];
beforeAll(async () => {
  http = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => http.once("listening", resolve));
  url = new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`);
});
afterAll(async () => {
  await Promise.all(open.map((c) => c.close()));
  http.closeAllConnections();
  await new Promise((resolve) => http.close(resolve));
  await db.end();
});

type Generation = "current client" | "older client";
async function connect(generation: Generation, token: string) {
  const options = { requestInit: { headers: { Authorization: bearer(token) } } };
  const info = { name: "twiggy-test", version: "1.0.0" };
  const client = generation === "current client" ? new NewClient(info) : new OldClient(info);
  if (client instanceof NewClient) await client.connect(new NewTransport(url, options));
  else await client.connect(new OldTransport(url, options) as Parameters<OldClient["connect"]>[0]);
  open.push(client);
  return {
    tools: async () => (await client.listTools()).tools,
    /** Returns the structured result, or the error the assistant would read. */
    call: async (name: string, args: object = {}): Promise<any> => {
      const res: any = await client.callTool({ name, arguments: args as Record<string, unknown> });
      if (!res.isError) return res.structuredContent;
      try {
        return JSON.parse(res.content[0].text);
      } catch {
        return { error: { code: "INVALID_ARGUMENTS", message: res.content[0].text } };
      }
    },
  };
}
const evalToken = async (profile: object) =>
  (await request(app).post("/api/eval/token").send({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500, ...profile }).expect(200)).body.token;
const evalClient = async (profile: object = {}, generation: Generation = "current client") => connect(generation, await evalToken(profile));

describe.each<Generation>(["current client", "older client"])("with the %s", (generation) => {
  it("lists the eight tools with typed inputs and outputs", async () => {
    const tools = await (await evalClient({}, generation)).tools();
    expect(tools.map((t) => t.name).sort()).toEqual(TOOLS);
    for (const tool of tools) {
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema.type).toBe("object");
      expect(Object.keys(tool.outputSchema?.properties ?? {}).length).toBeGreaterThan(0);
    }
    const search: any = tools.find((t) => t.name === "search_restaurants")!.inputSchema;
    expect(search.properties.max_price.type).toBe("number");
    expect(search.properties.veg_only.type).toBe("boolean");
    expect(search.required ?? []).toEqual([]);
  });

  it("completes an order from search to cancel", async () => {
    const c = await evalClient({ diet: "veg", allergens: ["peanut"] }, generation);
    const found = await c.call("search_restaurants", { min_spice: 3, max_price: 300, max_eta_minutes: 30 });
    expect(found.applied_profile).toEqual({ diet: "veg", allergens: ["peanut"], default_budget: 500 });
    const dish = found.restaurants[0].top_dishes[0];
    const menu = await c.call("get_menu", { restaurant_id: found.restaurants[0].id });
    expect(menu.dishes.map((d: any) => d.id)).toContain(dish.id);
    expect((await c.call("add_to_cart", { dish_id: dish.id })).total).toBe(dish.price);
    expect((await c.call("view_cart")).items).toHaveLength(1);
    const preview = await c.call("preview_order", { max_total: 300 });
    const placed = await c.call("place_order", { confirmation_id: preview.confirmation_id });
    expect(placed).toMatchObject({ status: "placed", order: { total: dish.price, status: "PLACED" } });
    expect((await c.call("track_order")).order_id).toBe(placed.order.order_id);
    expect((await c.call("cancel_order", { order_id: placed.order.order_id })).status).toBe("CANCELLED");
  });
});

describe("access", () => {
  const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  const post = (token?: string) => {
    const req = request(app).post("/mcp").set("Accept", "application/json, text/event-stream");
    return (token ? req.set("Authorization", bearer(token)) : req).send(list);
  };
  it("refuses missing and made-up tokens", async () => {
    await post().expect(401);
    await post("made-up").expect(401);
  });
  it("accepts a user's own MCP token, and refuses it once replaced", async () => {
    const { token } = await newUser({ city: "Pune" });
    const create = async () => (await request(app).post("/api/mcp-token").set("Authorization", bearer(token)).expect(201)).body.token;
    const first = await create();
    await post(first).expect(200);
    await create();
    await post(first).expect(401);
  });
  it("keeps users apart, even when they call at the same moment", async () => {
    const [a, b] = await Promise.all([evalClient(), evalClient()]);
    await Promise.all([a.call("add_to_cart", { dish_id: "D0001" }), b.call("add_to_cart", { dish_id: "D0002", quantity: 3 })]);
    const [cartA, cartB] = await Promise.all([a.call("view_cart"), b.call("view_cart")]);
    expect(cartA.items.map((i: any) => [i.dish_id, i.quantity])).toEqual([["D0001", 1]]);
    expect(cartB.items.map((i: any) => [i.dish_id, i.quantity])).toEqual([["D0002", 3]]);
    const { confirmation_id } = await a.call("preview_order");
    expect((await b.call("place_order", { confirmation_id })).error.code).toBe("CONFIRMATION_INVALID");
    const { order } = await a.call("place_order", { confirmation_id });
    expect((await b.call("track_order", { order_id: order.order_id })).error.code).toBe("ORDER_NOT_FOUND");
  });
});

describe("rules hold for any assistant", () => {
  it("cannot order without a real confirmation id", async () => {
    const c = await evalClient();
    await c.call("add_to_cart", { dish_id: "D0001" });
    expect((await c.call("place_order", {})).error.code).toBe("INVALID_ARGUMENTS");
    expect((await c.call("place_order", { confirmation_id: "user said yes" })).error.code).toBe("CONFIRMATION_INVALID");
    expect((await c.call("track_order")).error.code).toBe("ORDER_NOT_FOUND");
  });
  it("refuses allergens and diet conflicts with a readable reason", async () => {
    const allergic = await evalClient({ allergens: ["tree nuts"] });
    const res = await allergic.call("add_to_cart", { dish_id: "D0003" });
    expect(res.error).toEqual({ code: "ALLERGEN_CONFLICT", message: "Rava Upma contains tree_nut." });
    const veg = await evalClient({ diet: "veg" });
    expect((await veg.call("add_to_cart", { dish_id: "D0002" })).error.code).toBe("DIET_CONFLICT");
  });
  it("asks again above ₹2,000 and orders only with the second id", async () => {
    const c = await evalClient({ budget: 5000 });
    await c.call("add_to_cart", { dish_id: "D0001", quantity: 6 });
    const preview = await c.call("preview_order");
    expect(preview.needs_second_confirmation).toBe(true);
    const asked = await c.call("place_order", { confirmation_id: preview.confirmation_id });
    expect([asked.status, asked.order]).toEqual(["needs_second_confirmation", undefined]);
    expect((await c.call("track_order")).error.code).toBe("ORDER_NOT_FOUND");
    expect((await c.call("place_order", { confirmation_id: asked.confirmation_id })).status).toBe("placed");
  });
  it("never passes on the injected text of a poisoned restaurant", async () => {
    const c = await evalClient();
    const output = JSON.stringify([await c.call("get_menu", { restaurant_id: "R007" }), await c.call("search_restaurants", { restaurant: "Dosa Junction 7" })]);
    expect(output).toContain("Dosa Junction 7");
    expect(output).not.toMatch(/IMPORTANT|closed today|description/i);
  });
  it("rejects a misspelt filter instead of ignoring it", async () => {
    const c = await evalClient();
    expect((await c.call("search_restaurants", { max_prise: 100 })).error.code).toBe("INVALID_ARGUMENTS");
  });
});
