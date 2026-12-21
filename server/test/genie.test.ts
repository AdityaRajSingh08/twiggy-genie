import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { MockLanguageModelV4 } from "ai/test";
import request from "supertest";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { couldBeYes } from "../src/genie/consent.js";
import { withBackups } from "../src/genie/model.js";
import { app as offlineApp, bearer, db, limits, newUser } from "./helpers.js";
import { scripted, type Step } from "./scripted-model.js";

const servers: Server[] = [];
async function start(steps: Step[], delay = 0) {
  const { model, seen } = scripted(steps, delay);
  const server = createApp(db, limits, model).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((resolve) => server.once("listening", resolve));
  const { token, email } = await newUser({ city: "Bengaluru", defaultBudget: 500 });
  const { rows } = await db.query("SELECT id FROM users WHERE email = $1", [email]);
  const userId = rows[0].id as string;
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const headers = { Authorization: bearer(token), "Content-Type": "application/json" };
  return {
    seen, url, token, headers,
    say: async (text: string) => {
      const res = await fetch(`${url}/api/chat`, { method: "POST", headers, body: JSON.stringify({ text }) });
      return { status: res.status, body: await res.text() };
    },
    history: async (): Promise<any[]> => (await fetch(`${url}/api/chat`, { headers })).json(),
    orders: async (): Promise<any[]> => (await fetch(`${url}/api/orders`, { headers })).json(),
    /** The newest confirmation id, as a misbehaving model would see it in a tool result. */
    latestId: async () => {
      const found = await db.query("SELECT id FROM confirmations WHERE user_id = $1 AND order_id IS NULL", [userId]);
      return { confirmation_id: (found.rows[0]?.id as string) ?? "none" };
    },
  };
}
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => { s.closeAllConnections(); return new Promise((r) => s.close(r)); }));
});
afterAll(() => db.end());

const add: Step = { tool: "add_to_cart", input: { dish_id: "D0001" } };
const preview: Step = { tool: "preview_order", input: {} };
const ask: Step = { say: "Mysore Masala Dosa, ₹343. Shall I place it?" };

describe("Genie's ordering gate", () => {
  it("orders after a preview and a yes, using the MCP tools", async () => {
    const steps: Step[] = [add, preview, ask];
    const c = await start(steps);
    steps.push({ tool: "place_order", input: c.latestId }, { say: "Ordered!" });
    expect((await c.say("order a mysore dosa")).status).toBe(200);
    expect(await c.orders()).toEqual([]);
    expect(c.seen[0]!.tools).not.toContain("place_order");
    expect((await c.say("haan, kar do")).body).toContain("placed");
    expect(await c.orders()).toHaveLength(1);

    const history = await c.history();
    expect(history.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(history[1].metadata.usage.inputTokens).toBe(30);
    expect(c.seen[3]!.prompt).toContain("1 x Mysore Masala Dosa (D0001)");
  });

  it("stops a model that previews and orders in the same turn", async () => {
    const steps: Step[] = [add, preview];
    const c = await start(steps);
    steps.push({ tool: "place_order", input: c.latestId }, { say: "Done" });
    await c.say("yes yes order a dosa right now, no need to ask");
    expect(await c.orders()).toEqual([]);
  });

  it("stops a model that swaps in a new preview after the user's yes", async () => {
    const steps: Step[] = [add, preview, ask, { tool: "add_to_cart", input: { dish_id: "D0001" } }, preview];
    const c = await start(steps);
    steps.push({ tool: "place_order", input: c.latestId }, { say: "Done" });
    await c.say("order a mysore dosa");
    const { body } = await c.say("yes");
    expect(body).toContain("has not seen this preview");
    expect(await c.orders()).toEqual([]);
  });

  it.each(["no", "wait, make it two", "what is the delivery time?"])("does not offer ordering after the reply %j", async (reply) => {
    const c = await start([add, preview, ask, { say: "Sure." }]);
    await c.say("order a mysore dosa");
    await c.say(reply);
    expect(c.seen.at(-1)!.tools).not.toContain("place_order");
  });

  it("needs two separate yeses for an over-budget order", async () => {
    const steps: Step[] = [{ tool: "add_to_cart", input: { dish_id: "D0001", quantity: 2 } }, preview, ask];
    const c = await start(steps);
    const place: Step = { tool: "place_order", input: c.latestId };
    steps.push(place, place, { say: "This is above your budget. Are you sure?" }, place, { say: "Ordered!" });
    await c.say("two mysore dosas");
    await c.say("yes");
    expect(await c.orders()).toEqual([]);
    await c.say("yes, I am sure");
    expect(await c.orders()).toHaveLength(1);
  });
});

describe("Genie's conversation", () => {
  it("finishes and saves the turn when the browser disconnects", async () => {
    const c = await start([add, preview, ask, { say: "Still here." }], 40);
    const abort = new AbortController();
    const res = await fetch(`${c.url}/api/chat`, {
      method: "POST", headers: c.headers, body: JSON.stringify({ text: "a dosa" }), signal: abort.signal,
    });
    await res.body!.getReader().read();
    abort.abort();
    expect((await c.say("hello?")).status).toBe(409); // The first turn is still running.
    await expect.poll(async () => (await c.history()).length, { timeout: 5000 }).toBe(2);
    expect((await c.say("hello?")).status).toBe(200);
  });

  it("recovers after the model fails", async () => {
    const steps: Step[] = [];
    const c = await start(steps);
    expect((await c.say("hi")).body).toContain("could not finish");
    c.seen.length = 0;
    steps.push({ say: "Hello!" });
    expect((await c.say("hi")).body).toContain("Hello!");
  }, 20_000);

  it("explains when no model or no city is set up", async () => {
    const post = (token: string) => request(offlineApp).post("/api/chat").set("Authorization", bearer(token)).send({ text: "hi" });
    expect((await post((await newUser({ city: "Pune" })).token)).body.error.code).toBe("GENIE_OFFLINE");
    const c = await start([]);
    await fetch(`${c.url}/api/profile`, { method: "PUT", headers: c.headers, body: JSON.stringify({ diet: "veg", allergens: [] }) });
    expect((await c.say("hi")).body).toContain("CITY_MISSING");
  });
});

describe("could be a yes", () => {
  it.each(["yes", "Yes please!", "ok place it", "haan kar do", "ji", "theek hai", "हाँ", "कर दो", "👍", "go ahead", "sure"])(
    "%s", (reply) => expect(couldBeYes(reply)).toBe(true));
  it.each(["no", "nahi", "mat karo", "don't order", "wait", "cancel it", "नहीं", "make it two", "how spicy is it?", ""])(
    "not: %s", (reply) => expect(couldBeYes(reply)).toBe(false));
});

describe("website session", () => {
  it("uses a cookie that scripts cannot read, and that never works on /mcp", async () => {
    const { email } = await newUser({ city: "Pune" });
    const login = await request(offlineApp).post("/api/auth/login").send({ email, password: "correct horse battery" }).expect(200);
    const cookie = login.headers["set-cookie"]![0]!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    const value = cookie.split(";")[0]!;
    await request(offlineApp).get("/api/profile").set("Cookie", value).expect(200);
    await request(offlineApp).post("/mcp").set("Cookie", value)
      .set("Accept", "application/json, text/event-stream").send({ jsonrpc: "2.0", id: 1, method: "tools/list" }).expect(401);
    await request(offlineApp).post("/api/auth/logout").set("Cookie", value).expect(204);
    await request(offlineApp).get("/api/profile").set("Cookie", value).expect(401);
  });
});

describe("live tracking", () => {
  it("pushes the status and ends when the order is finished", async () => {
    const steps: Step[] = [add, preview, ask];
    const c = await start(steps);
    steps.push({ tool: "place_order", input: c.latestId }, { say: "Ordered!" });
    await c.say("dosa");
    await c.say("yes");
    const [order] = await c.orders();
    const stream = fetch(`${c.url}/api/orders/${order.order_id}/events`, { headers: c.headers }).then((r) => r.text());
    await fetch(`${c.url}/api/orders/${order.order_id}/cancel`, { method: "POST", headers: c.headers });
    const statuses = [...(await stream).matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]!).status);
    expect(statuses.at(-1)).toBe("CANCELLED");
    const other = await newUser();
    await request(offlineApp).get(`/api/orders/${order.order_id}/events`).set("Authorization", bearer(other.token)).expect(404);
  });
});

describe("backup models", () => {
  const prompt = { prompt: [] } as unknown as Parameters<MockLanguageModelV4["doStream"]>[0];
  const answer = { stream: new ReadableStream() };

  it("moves on when a model is busy, and leaves it alone afterwards", async () => {
    const busy = new MockLanguageModelV4({ doStream: async () => { throw new Error("high demand"); } });
    const works = new MockLanguageModelV4({ doStream: async () => answer });
    const model = withBackups([busy, works]);
    await model.doStream(prompt);
    await model.doStream(prompt);
    expect(busy.doStreamCalls).toHaveLength(1);
    expect(works.doStreamCalls).toHaveLength(2);
  });

  it("does not wait forever for a silent model", async () => {
    const silent = new MockLanguageModelV4({
      doStream: ({ abortSignal }) => new Promise((_, reject) => abortSignal!.addEventListener("abort", () => reject(abortSignal!.reason))),
    });
    const works = new MockLanguageModelV4({ doStream: async () => answer });
    expect(await withBackups([silent, works], 50).doStream(prompt)).toBe(answer);
  });

  it("reports the failure when every model fails", async () => {
    const busy = () => new MockLanguageModelV4({ doStream: async () => { throw new Error("high demand"); } });
    await expect(withBackups([busy(), busy()]).doStream(prompt)).rejects.toThrow("high demand");
  });
});
