import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { MockLanguageModelV4 } from "ai/test";
import request from "supertest";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { couldBeYes } from "../src/genie/consent.js";
import { replyLanguage } from "../src/genie/language.js";
import { amountIn, limitIn, statedLimit } from "../src/genie/limit.js";
import { withBackups } from "../src/genie/model.js";
import { readsOut, soundIn } from "../src/genie/voice.js";
import type { Speaker } from "../src/genie/voice.js";
import { app as offlineApp, bearer, db, limits, newUser } from "./helpers.js";
import { scripted, type Step } from "./scripted-model.js";

const servers: Server[] = [];
async function start(steps: Step[], delay = 0, speaker: Speaker | null = null) {
  const { model, seen } = scripted(steps, delay);
  const server = createApp(db, limits, model, speaker).listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((resolve) => server.once("listening", resolve));
  const { token, email } = await newUser({ city: "Bengaluru", defaultBudget: 500 });
  const { rows } = await db.query("SELECT id FROM users WHERE email = $1", [email]);
  const userId = rows[0].id as string;
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const headers = { Authorization: bearer(token), "Content-Type": "application/json" };
  return {
    seen, url, token, headers,
    say: async (text: string, spoken?: boolean) => {
      const res = await fetch(`${url}/api/chat`, { method: "POST", headers, body: JSON.stringify({ text, spoken }) });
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

const add = { tool: "add_to_cart", input: { dish_id: "D0001" } };
const preview = { tool: "preview_order", input: {} };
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

  it("tells the model that nothing is ordered after an unclear reply, and only then", async () => {
    const c = await start([add, preview, ask, { say: "It is one dosa. Shall I place the order?" }, { say: "Shall I?" }]);
    await c.say("order a mysore dosa");
    await c.say("ok the first one");
    expect(c.seen.at(-1)!.tools).not.toContain("place_order");
    expect(c.seen.at(-1)!.prompt).toContain("Nothing has been ordered");
    expect(c.seen[0]!.prompt).not.toContain("Nothing has been ordered");
    expect(await c.orders()).toEqual([]);
  });

  it("makes a new preview for a yes when none was on screen, so that the next yes can order", async () => {
    const c = await start([add, preview, ask, { say: "It is one dosa. Shall I?" }, preview, ask]);
    await c.say("order a mysore dosa");
    await c.say("ok the first one");
    await c.say("yes, place the order");
    expect(c.seen.at(-2)!.forced).toBe("preview_order");
    expect(await c.orders()).toEqual([]);
    expect((await c.latestId()).confirmation_id).not.toBe("none");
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

describe("the user's own price limit", () => {
  it("is applied when the model forgets it, until the user names a new amount", async () => {
    const c = await start([
      add, preview, { say: "It costs ₹343, above your limit." },
      preview, { say: "Still above it." },
      preview, ask,
    ]);
    expect((await c.say("a dosa under 150")).body).toContain("OVER_LIMIT");
    expect((await c.say("okay, I'll take your first suggestion")).body).toContain("OVER_LIMIT");
    expect((await c.latestId()).confirmation_id).toBe("none");
    expect((await c.say("fine, up to 400")).body).toContain("confirmation_id");
  });

  it.each([
    ["200", 200], ["okay, 200", 200], ["₹250", 250], ["haan 300 rupees", 300], ["make it 1k", 1000], ["chalo 250 kar do", 250],
    ["okay", undefined], ["2", undefined], ["200 plates of idli", undefined], ["Spice House 79", undefined], ["the 184 one", undefined],
  ])("understands %j as an answer to 'up to how much?'", (text, amount) => expect(amountIn(text)).toBe(amount));

  it("changes the limit when the user answers with a bare amount, but starts none from it", () => {
    const user = (text: string) => ({ id: text, role: "user" as const, parts: [{ type: "text" as const, text }] });
    expect(statedLimit([user("a dessert under 150"), user("okay")])).toBe(150);
    expect(statedLimit([user("a dessert under 150"), user("okay"), user("200")])).toBe(200);
    expect(statedLimit([user("a dessert under 150"), user("forget the budget")])).toBe(null);
    expect(statedLimit([user("a dessert"), user("200")])).toBe(null);
  });

  it("tells the model to ask for the amount", async () => {
    const c = await start([{ say: "Sure, up to how much?" }]);
    await c.say("a dessert under 150");
    expect(c.seen[0]!.prompt).toContain("up to how much?");
  });

  it("limits searches too", async () => {
    const c = await start([{ tool: "search_restaurants", input: { max_price: 900 } }, { say: "Here you go." }]);
    await c.say("something under 150");
    const [, reply] = await c.history();
    const found = reply.parts.find((p: any) => p.type === "dynamic-tool" || p.type.startsWith("tool-")).output.structuredContent;
    const prices = [...JSON.stringify(found).matchAll(/"price":(\d+)/g)].map((m) => Number(m[1]));
    expect(prices.length).toBeGreaterThan(0);
    expect(Math.max(...prices)).toBeLessThanOrEqual(150);
  });

  it("asks again when a yes comes with a lower limit", async () => {
    const c = await start([add, preview, ask, { say: "That is above ₹200." }]);
    await c.say("order a mysore dosa");
    await c.say("yes, but under 200");
    expect(c.seen.at(-1)!.tools).not.toContain("place_order");
  });

  it("ends when the order is placed", async () => {
    const steps: Step[] = [add, preview, ask];
    const c = await start(steps);
    steps.push({ tool: "place_order", input: c.latestId }, { say: "Ordered!" }, add, preview, ask);
    await c.say("a dosa under 400");
    await c.say("yes");
    expect(await c.orders()).toHaveLength(1);
    await c.say("another dosa");
    expect(c.seen[5]!.prompt).not.toContain("Price limit the user gave");
    expect(c.seen[0]!.prompt).toContain("Price limit the user gave for this order: ₹400");
  });

  it.each([
    ["a dessert under 150", 150], ["something spicy under 300 that arrives in 30 minutes", 300],
    ["below ₹1,200 please", 1200], ["300 se kam mein kuch", 300], ["₹250 tak", 250], ["my budget is 400", 400],
    ["under 2k", 2000], ["not under 300, up to 500", 500], ["200 rupees max", 200], ["under Rs. 40", 40],
    ["no limit", null], ["forget the budget", null],
    ["within 30 minutes", undefined], ["under 300 calories", undefined], ["under 300 each", undefined],
    ["under 100 rupees per person", undefined], ["up to 2 biryanis", undefined], ["chicken 65", undefined], ["yes", undefined],
    ["within 45 min, under 500", 500],
  ])("reads %j as %s", (text, limit) => expect(limitIn(text)).toBe(limit));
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
  it.each(["no", "nahi", "mat karo", "don't order", "wait", "cancel it", "नहीं", "make it two", "how spicy is it?", "", "ok the first one", "haan ek kam kar do", "2 kar do", "yes, but add a dessert", "pehla wala theek hai", "हाँ एक और कर दो"])(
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

describe("a model that stops without a word", () => {
  const textOf = (m: any) => m.parts.map((p: any) => p.text ?? "").join("");
  const silent: Step = { say: "" };
  const failing: Step = { tool: "none", input: () => Promise.reject(new Error("quota")) };

  it.each([["says nothing", silent], ["fails", failing]])("still tells a speaking user to tap when it %s after a preview", async (_, step) => {
    const c = await start([add, preview, ask, preview, step]);
    await c.say("mujhe ek dosa chahiye", true);
    const { body } = await c.say("haan, order.", true);
    expect(body).not.toContain('"type":"error"');
    expect(textOf((await c.history()).at(-1))).toBe('Sab ready hai, ₹343, par abhi order nahi hua. "Yes, place the order" tap kar do.');
    expect(await c.orders()).toEqual([]);
  });

  it("asks a typing user, whose yes then orders", async () => {
    const steps: Step[] = [add, preview, silent];
    const c = await start(steps);
    steps.push({ tool: "place_order", input: c.latestId }, silent);
    await c.say("order a mysore dosa");
    expect(textOf((await c.history()).at(-1))).toContain("Shall I place the order?");
    await c.say("yes");
    expect(textOf((await c.history()).at(-1))).toBe("Your order is placed!");
    expect(await c.orders()).toHaveLength(1);
  });

  it("never leaves out the warning about the budget", async () => {
    const c = await start([{ tool: "add_to_cart", input: { dish_id: "D0001", quantity: 2 } }, preview, silent]);
    await c.say("two mysore dosas");
    const text = textOf((await c.history()).at(-1));
    expect(text).toMatch(/budget/i);
    expect(text).toContain("Shall I place the order?");
  });

  it("asks again when there is nothing to report, and still shows a failure", async () => {
    const c = await start([silent, failing]);
    await c.say("something nice");
    expect(textOf((await c.history()).at(-1))).toContain("say that again");
    expect((await c.say("something nice")).body).toContain('"type":"error"');
    expect(textOf((await c.history()).at(-1))).toBe("");
  });

  it("adds nothing to a normal reply", async () => {
    const c = await start([add, preview, ask]);
    await c.say("order a mysore dosa");
    expect(textOf((await c.history()).at(-1))).toBe("Mysore Masala Dosa, ₹343. Shall I place it?");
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

  it("still uses a slow model when the faster one fails", async () => {
    const slow = new MockLanguageModelV4({ doStream: async () => { await new Promise((r) => setTimeout(r, 150)); return answer; } });
    const busy = new MockLanguageModelV4({ doStream: async () => { throw new Error("high demand"); } });
    const model = withBackups([slow, busy], 30);
    expect(await model.doStream(prompt)).toBe(answer);
    expect(await model.doStream(prompt)).toBe(answer);
  });

  it("asks a resting model again when the others fail", async () => {
    let healthy = false;
    const first = new MockLanguageModelV4({ doStream: async () => { if (!healthy) throw new Error("high demand"); return answer; } });
    const second = new MockLanguageModelV4({ doStream: async () => { if (healthy) throw new Error("high demand"); return answer; } });
    const model = withBackups([first, second]);
    await model.doStream(prompt);
    healthy = true;
    expect(await model.doStream(prompt)).toBe(answer);
  });

  it("stops every model when the caller gives up", async () => {
    const waiting = () => new MockLanguageModelV4({
      doStream: ({ abortSignal }) => new Promise((_, reject) => abortSignal!.addEventListener("abort", () => reject(abortSignal!.reason))),
    });
    const caller = new AbortController();
    const answered = withBackups([waiting(), waiting()], 10).doStream({ ...prompt, abortSignal: caller.signal });
    setTimeout(() => caller.abort(new Error("closed")), 40);
    await expect(answered).rejects.toThrow("closed");
  });

  it("reports the failure when every model fails", async () => {
    const busy = () => new MockLanguageModelV4({ doStream: async () => { throw new Error("high demand"); } });
    await expect(withBackups([busy(), busy()]).doStream(prompt)).rejects.toThrow("high demand");
  });
});

it("runs tools in the order asked, even when they are asked for together", async () => {
  const c = await start([{ together: [add, preview] }, ask]);
  await c.say("a mysore dosa");
  const parts = (await c.history()).at(-1).parts.filter((p: any) => p.output);
  expect(parts).toHaveLength(2);
  expect(parts[1].output.isError).toBeFalsy();
  expect(parts[1].output.structuredContent.cart.items).toHaveLength(1);
});

describe("the user's usual order", () => {
  it("is given to Genie with its ids, and ordering it still needs a yes", async () => {
    const steps: Step[] = [add, preview, ask];
    const c = await start(steps);
    await c.say("a mysore dosa");
    expect(c.seen[0]!.prompt).toContain("No past orders");
    steps.push({ tool: "place_order", input: c.latestId }, { say: "Ordered!" });
    await c.say("yes");
    expect(await c.orders()).toHaveLength(1);

    steps.push(add, preview, ask);
    await c.say("order my usual");
    const turn = c.seen[5]!;
    expect(turn.prompt).toContain("(D0001)");
    expect(turn.prompt).toContain("Ordered once");
    expect(turn.prompt).toContain("The same as last time from Chaat Hub 1, the Mysore Masala Dosa, or something new today?");
    steps.push(ask);
    await c.say("bhook lagi hai yaar");
    expect(c.seen.at(-1)!.prompt).toContain("Chaat Hub 1 se pichhli baar wala, Mysore Masala Dosa, ya aaj kuch naya?");
    expect(turn.tools).not.toContain("place_order");
    expect(await c.orders()).toHaveLength(1);
  });
});

describe("the language Genie answers in", () => {
  const said = (...texts: string[]) =>
    replyLanguage(texts.map((text, i) => ({ id: String(i), role: "user" as const, parts: [{ type: "text" as const, text }] })));

  it.each([
    ["make it two", "English"],
    ["egg fried rice please", "English"],
    ["veg chow mein under 200", "English"],
    ["paneer tikka and gulab jamun", "English"],
    ["order my usual", "English"],
    ["kuch halka lunch, 250 ke andar", "Hinglish"],
    ["mera usual mangwa do", "Hinglish"],
    ["Peanut mat dalna", "Hinglish"],
    ["मुझे कुछ तीखा चाहिए", "Hindi"],
    ["எனக்கு தோசை வேண்டும்", "the language of the user"],
  ])("%s: %s", (text, language) => expect(said(text)).toContain(language));

  it("follows the newest message that shows a language", () => {
    expect(said("kuch teekha chahiye", "Yes, place the order")).toContain("Hinglish");
    expect(said("kuch teekha chahiye", "show me desserts instead")).toBe("English");
    expect(said("ok")).toBe("English");
  });

  it.each([
    ["Can you speak in Hindi?", "Hinglish"],
    ["talk to me in hindi", "Hinglish"],
    ["Hindi mein bolo", "Hinglish"],
    ["हिंदी में बात करो", "Hindi"],
    ["punjabi mein bolo", "Punjabi"],
    ["don't speak in Hindi, speak English", "English"],
  ])("does what the user asks: %s", (text, language) => {
    expect(said("something spicy", text)).toContain(language);
    expect(said(text, "show me desserts under 200")).toContain(language); // Stays until they ask for another one.
  });
  it("does not take a cuisine for a language", () => {
    expect(said("something Punjabi for dinner")).toBe("English");
    expect(said("can you speak in Hindi?", "ok now speak in English")).toBe("English");
  });

  it("is given to the model", async () => {
    const c = await start([{ say: "Your cart is empty. What would you like?" }]);
    await c.say("make it two");
    expect(c.seen[0]!.prompt).toContain("Write this reply in English");
  });
});

describe("voice", () => {
  it("never orders on a spoken yes, but a tap still works after a new preview", async () => {
    const steps: Step[] = [add, preview, ask];
    const c = await start(steps);
    await c.say("a mysore dosa", true);
    // A model that tries to order anyway: the tool is not there.
    steps.push({ tool: "place_order", input: c.latestId }, preview, { say: "Please tap Yes, place the order." });
    await c.say("yes place the order", true);
    expect(c.seen[3]!.tools).not.toContain("place_order");
    expect(c.seen[3]!.prompt).toContain("cannot be placed by voice");
    // The new preview is what brings the button back, so the model has no choice about it.
    expect(c.seen.map((s) => s.forced)).toEqual([undefined, undefined, undefined, "preview_order", undefined, undefined]);
    expect(await c.orders()).toEqual([]);

    steps.push({ tool: "place_order", input: async () => {
      const output = (await c.history()).at(-1).parts.filter((p: any) => p.output?.structuredContent?.confirmation_id).at(-1).output;
      return { confirmation_id: output.structuredContent.confirmation_id };
    } }, { say: "Ordered!" });
    await c.say("Yes, place the order");
    expect(await c.orders()).toHaveLength(1);
  });

  it("does not mention voice for typed messages", async () => {
    const c = await start([{ say: "Hi!" }]);
    await c.say("hello");
    expect(c.seen[0]!.prompt).not.toContain("cannot be placed by voice");
  });

  it.each([
    ["300 रुपये के अंदर कुछ तीखा", 300],
    ["₹250 के अन्दर", 250],
    ["150 रुपए तक मीठा", 150],
  ])("finds the limit in Hindi speech: %s", (text, limit) => expect(limitIn(text)).toBe(limit));
});

describe("listening and speaking", () => {
  const wav = Buffer.alloc(44 + 3200);
  wav.write("RIFF", 0);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16000, 24);
  const listen = (c: { url: string; headers: Record<string, string> }, body: Buffer, type = "audio/wav") =>
    fetch(`${c.url}/api/listen`, { method: "POST", headers: { ...c.headers, "Content-Type": type }, body: new Uint8Array(body) });
  const speak = (c: { url: string; headers: Record<string, string> }, text: string) =>
    fetch(`${c.url}/api/speak`, { method: "POST", headers: c.headers, body: JSON.stringify({ text }) });

  it("returns the words, or an empty text if nobody spoke", async () => {
    const c = await start([{ say: " mujhe mutton biryani khani hai\n" }, { say: "NO_SPEECH 00:00" }]);
    expect(await (await listen(c, wav)).json()).toEqual({ text: "mujhe mutton biryani khani hai" });
    expect(await (await listen(c, wav)).json()).toEqual({ text: "" });
    expect(await c.history()).toEqual([]); // Hearing alone sends nothing to Genie.
  });

  it("refuses anything that is not a recording, and anyone not logged in", async () => {
    const c = await start([]);
    expect((await listen(c, Buffer.from("hello"))).status).toBe(400);
    expect((await listen(c, wav, "text/plain")).status).toBe(400);
    expect((await listen({ url: c.url, headers: {} }, wav)).status).toBe(401);
    expect((await speak({ url: c.url, headers: { "Content-Type": "application/json" } }, "hi")).status).toBe(401);
  });

  it("explains a failure to listen without leaking details", async () => {
    const c = await start([]); // The script is empty, so the model throws.
    const res = await listen(c, wav);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: { code: "LISTENING_FAILED" } });
  });

  it("passes the voice on while it is still being made, or sends nothing so that the browser speaks", async () => {
    let finish = () => {};
    const rest = new Promise<void>((resolve) => (finish = resolve));
    async function* sound() {
      yield Buffer.from([1, 0]);
      await rest;
      yield Buffer.from([2, 0]);
    }
    const c = await start([], 0, async (text) => (text === "busy" ? null : { rate: 24000, sound: sound() }));
    const res = await speak(c, "Mangwa doon?");
    expect(res.headers.get("content-type")).toBe("audio/L16;rate=24000");
    const reader = res.body!.getReader();
    expect([...(await reader.read()).value!]).toEqual([1, 0]); // Arrives before the rest exists.
    finish();
    expect([...(await reader.read()).value!]).toEqual([2, 0]);
    expect((await speak(c, "busy")).status).toBe(204);
    expect((await speak(await start([]), "hi")).status).toBe(204);
  });

  it.each([
    ["<line>I can't get", true],
    ["i can’t get", true],
    ["<line>", null],
    ["That sounds absolutely delicious", false],
  ])("plays a live voice only if it reads the reply out: %s", (spoken, verdict) => {
    expect(readsOut("I can't get you egg fried rice, it has egg.", spoken)).toBe(verdict);
  });

  it("reads the sound out of Google's events, also when they arrive in pieces", async () => {
    const event = (data: Buffer, mimeType: string) =>
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType, data: data.toString("base64") } }] } }] })}\r\n\r\n`;
    const all = Buffer.from(event(Buffer.from([1, 2]), "audio/l16; rate=16000") + event(wav, "audio/wav") + 'data: {"usageMetadata":{}}\n\n');
    async function* split() {
      for (let i = 0; i < all.length; i += 50) yield all.subarray(i, i + 50);
    }
    const found = [];
    for await (const piece of soundIn(split())) found.push([piece.rate, piece.samples.length]);
    expect(found).toEqual([[16000, 2], [16000, 3200]]); // A whole file loses its header.
  });

  it("keeps the chat's language when the user taps a dish card", () => {
    const said = (text: string) => ({ id: text, role: "user" as const, parts: [{ type: "text" as const, text }] });
    expect(replyLanguage([said("mujhe kuch meetha khana hai"), said("I'll take the Rasmalai from Dosa Junction 7")])).toContain("Hinglish");
    expect(replyLanguage([said("chup ho ja yaar"), said("mutton biryani khani hai")])).toContain("Hinglish");
  });
});
