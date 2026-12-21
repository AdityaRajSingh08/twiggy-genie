import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { findTokenOwner } from "../src/auth/tokens.js";
import { getProfile } from "../src/profile/profile.js";
import { app, bearer, db } from "./helpers.js";

afterAll(() => db.end());

const create = (body: object) => request(app).post("/api/eval/token").send(body);

describe("POST /api/eval/token", () => {
  it.each(["veg", "jain", "eggetarian", "nonveg"])("creates a %s user with the given profile", async (diet) => {
    const res = await create({ diet, allergens: ["Peanut", "milk"], city: "Pune", budget: 500 }).expect(200);
    expect(Object.keys(res.body)).toEqual(["token"]);
    const owner = await findTokenOwner(db, res.body.token);
    expect(owner?.kind).toBe("eval");
    expect(await getProfile(db, owner!.userId)).toEqual({
      name: null, address: null, city: "Pune", location: null, diet, allergens: ["dairy", "peanut"], defaultBudget: 500,
    });
  });

  it("creates a fresh user on every call", async () => {
    const body = { diet: "veg", allergens: [], city: "Pune", budget: 500 };
    const [a, b] = await Promise.all([create(body), create(body)]);
    const owners = await Promise.all([a, b].map((r) => findTokenOwner(db, r.body.token)));
    expect(owners[0]!.userId).not.toBe(owners[1]!.userId);
  });

  it("gives a token that cannot use the website's account endpoints", async () => {
    const { body } = await create({ diet: "veg", allergens: [], city: "Pune", budget: 500 });
    await request(app).get("/api/profile").set("Authorization", bearer(body.token)).expect(403);
  });

  it.each([
    ["unknown diet", { diet: "keto", allergens: [], city: "Pune", budget: 500 }],
    ["allergens as text", { diet: "veg", allergens: "peanut", city: "Pune", budget: 500 }],
    ["missing city", { diet: "veg", allergens: [], budget: 500 }],
    ["zero budget", { diet: "veg", allergens: [], city: "Pune", budget: 0 }],
  ])("rejects %s", async (_name, body) => {
    const res = await create(body);
    expect([res.status, res.body.error.code]).toEqual([400, "INVALID_INPUT"]);
  });
});
