import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, loadDemoAccounts } from "../src/auth/demo.js";
import { app, bearer, db, limits, newEmail, newUser, PASSWORD } from "./helpers.js";

afterAll(() => db.end());

const profileOf = (token: string) => request(app).get("/api/profile").set("Authorization", bearer(token));

describe("health checks", () => {
  it("/live answers without touching the database, and /health does not", async () => {
    const noDatabase = { query: () => Promise.reject(new Error("database is down")) } as unknown as typeof db;
    const broken = createApp(noDatabase, limits);
    await request(broken).get("/live").expect(200, { status: "ok" });
    await request(broken).get("/health").expect(500);
    await request(app).get("/health").expect(200, { status: "ok" });
  });
});

describe("sign up", () => {
  it("creates an account with a profile and a working session", async () => {
    const { token } = await newUser({
      name: "Asha", address: "12 MG Road", city: "Pune", diet: "jain",
      allergens: [" Peanut ", "peanut", "MILK"], defaultBudget: 400,
    });
    const res = await profileOf(token).expect(200);
    expect(res.body).toEqual({
      name: "Asha", address: "12 MG Road", city: "Pune", location: null, diet: "jain",
      allergens: ["dairy", "peanut"], defaultBudget: 400,
    });
  });

  it("keeps Hindi text and symbols intact", async () => {
    const { token } = await newUser({ name: "आशा", city: "पुणे", address: "Flat 2 – ₹ Road" });
    expect((await profileOf(token)).body).toMatchObject({ name: "आशा", city: "पुणे", address: "Flat 2 – ₹ Road" });
  });

  it("rejects a second account with the same email in different capitals", async () => {
    const { email } = await newUser();
    const res = await request(app).post("/api/auth/signup")
      .send({ email: email.toUpperCase(), password: PASSWORD, profile: { diet: "veg", allergens: [] } });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
  });

  it("creates only one account when the same sign-up arrives twice at once", async () => {
    const body = { email: newEmail(), password: PASSWORD, profile: { diet: "veg", allergens: [] } };
    const results = await Promise.all([1, 2].map(() => request(app).post("/api/auth/signup").send(body)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it.each([
    ["short password", { password: "short" }],
    ["invalid email", { email: "nope" }],
    ["unknown diet", { profile: { diet: "vegan-ish", allergens: [] } }],
    ["missing allergens", { profile: { diet: "veg" } }],
    ["misspelt profile field", { profile: { diet: "veg", allergens: [], alergens: ["peanut"] } }],
    ["negative budget", { profile: { diet: "veg", allergens: [], defaultBudget: -5 } }],
  ])("rejects %s", async (_name, change) => {
    const body = { email: newEmail(), password: PASSWORD, profile: { diet: "veg", allergens: [] }, ...change };
    const res = await request(app).post("/api/auth/signup").send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_INPUT");
  });
});

describe("log in and out", () => {
  it("logs in with the right password", async () => {
    const { email } = await newUser();
    const res = await request(app).post("/api/auth/login").send({ email, password: PASSWORD }).expect(200);
    await profileOf(res.body.token).expect(200);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const { email } = await newUser();
    const wrong = await request(app).post("/api/auth/login").send({ email, password: "wrong password" });
    const unknown = await request(app).post("/api/auth/login").send({ email: newEmail(), password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it("logout cancels that session only", async () => {
    const { email, token } = await newUser();
    const other = await request(app).post("/api/auth/login").send({ email, password: PASSWORD });
    await request(app).post("/api/auth/logout").set("Authorization", bearer(token)).expect(204);
    await profileOf(token).expect(401);
    await profileOf(other.body.token).expect(200);
  });

  it("stores neither passwords nor tokens in plain text", async () => {
    const { email, token } = await newUser();
    const { rows } = await db.query(
      "SELECT password_hash, token_hash FROM users JOIN api_tokens ON user_id = users.id WHERE email = $1", [email]);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(PASSWORD);
    expect(JSON.stringify(rows)).not.toContain(token);
  });
});

describe("tokens", () => {
  it.each([undefined, "Bearer", "Bearer made-up", "Basic abc"])("rejects the header %s", async (header) => {
    const req = request(app).get("/api/profile");
    const res = await (header ? req.set("Authorization", header) : req);
    expect(res.status).toBe(401);
    expect(res.headers["www-authenticate"]).toBe("Bearer");
  });

  it("rejects an expired token", async () => {
    const { email, token } = await newUser();
    await db.query(
      "UPDATE api_tokens SET expires_at = now() - interval '1 second' WHERE user_id = (SELECT id FROM users WHERE email = $1)",
      [email]);
    await profileOf(token).expect(401);
  });

  it("keeps one MCP token per user, and it cannot change the profile", async () => {
    const { email, token } = await newUser();
    const create = () => request(app).post("/api/mcp-token").set("Authorization", bearer(token)).expect(201);
    const first = (await create()).body.token;
    const second = (await create()).body.token;
    await profileOf(first).expect(401);
    await profileOf(second).expect(403);
    const { rows } = await db.query(
      "SELECT count(*)::int AS n FROM api_tokens JOIN users ON users.id = user_id WHERE email = $1 AND kind = 'mcp'", [email]);
    expect(rows[0].n).toBe(1);
  });
});

describe("user isolation", () => {
  it("one user's update never changes or shows another user's profile", async () => {
    const a = await newUser({ city: "Pune", allergens: ["peanut"] });
    const b = await newUser({ city: "Delhi", allergens: ["milk"] });
    await request(app).put("/api/profile").set("Authorization", bearer(a.token))
      .send({ diet: "nonveg", allergens: ["egg"], city: "Mumbai" }).expect(200);
    expect((await profileOf(a.token)).body).toMatchObject({ city: "Mumbai", allergens: ["egg"], diet: "nonveg" });
    expect((await profileOf(b.token)).body).toMatchObject({ city: "Delhi", allergens: ["dairy"], diet: "veg" });
  });

  it("rejects an attempt to name another user in the request", async () => {
    const a = await newUser();
    const b = await newUser({ city: "Delhi" });
    const { rows } = await db.query("SELECT id FROM users WHERE email = $1", [b.email]);
    await request(app).put("/api/profile").set("Authorization", bearer(a.token))
      .send({ userId: rows[0].id, diet: "nonveg", allergens: [] }).expect(400);
    expect((await profileOf(b.token)).body).toMatchObject({ city: "Delhi", diet: "veg" });
  });
});

describe("HTTP behaviour", () => {
  it("answers malformed JSON and unknown routes with clean errors", async () => {
    const bad = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{oops");
    expect([bad.status, bad.body.error.code]).toEqual([400, "BAD_REQUEST"]);
    const missing = await request(app).get("/api/nothing");
    expect([missing.status, missing.body.error.code]).toEqual([404, "NOT_FOUND"]);
  });

  it("limits repeated login attempts", async () => {
    const strict = createApp(db, { ...limits, AUTH_RATE_LIMIT: 2 });
    const attempt = () => request(strict).post("/api/auth/login").send({ email: newEmail(), password: "x" });
    expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(401);
    const third = await attempt();
    expect([third.status, third.body.error.code]).toEqual([429, "RATE_LIMITED"]);
  });
});

describe("demo accounts", () => {
  it.each(DEMO_ACCOUNTS)("lets anyone log in as $email, with the profile put back on every start", async ({ email, profile }) => {
    await loadDemoAccounts(db);
    const login = () => request(app).post("/api/auth/login").send({ email, password: DEMO_PASSWORD }).expect(200);
    const { token } = (await login()).body;
    const changed = { ...profile, diet: "jain", city: "Delhi" };
    await request(app).put("/api/profile").set("Authorization", bearer(token)).send(changed).expect(200);
    await loadDemoAccounts(db);
    const res = await request(app).get("/api/profile").set("Authorization", bearer((await login()).body.token)).expect(200);
    expect(res.body).toMatchObject(profile);
  });
});
