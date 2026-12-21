import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/app.js";
import { createPool } from "../src/db/pool.js";

export const db = createPool(process.env.TEST_DATABASE_URL!);
export const limits = { TRUST_PROXY: 0, AUTH_RATE_LIMIT: 1000, EVAL_RATE_LIMIT: 1000, CHAT_RATE_LIMIT: 1000 };
export const app = createApp(db, limits);

export const PASSWORD = "correct horse battery";
export const newEmail = () => `user-${randomUUID()}@example.com`;
export const bearer = (token: string) => `Bearer ${token}`;

export async function newUser(profile: object = {}) {
  const email = newEmail();
  const res = await request(app)
    .post("/api/auth/signup")
    .send({ email, password: PASSWORD, profile: { diet: "veg", allergens: [], ...profile } })
    .expect(201);
  return { email, token: res.body.token as string };
}
