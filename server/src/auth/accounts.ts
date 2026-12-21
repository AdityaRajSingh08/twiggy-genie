import { z } from "zod";
import { withTransaction, type Db } from "../db/pool.js";
import { AppError } from "../http/errors.js";
import { evalProfileInput, profileInput, saveProfile } from "../profile/profile.js";
import { hashPassword, verifyPassword } from "./passwords.js";
import { issueToken } from "./tokens.js";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const signupInput = z.strictObject({
  email,
  password: z.string().min(10, "Use at least 10 characters").max(200),
  profile: profileInput,
});
export const loginInput = z.strictObject({ email, password: z.string().min(1).max(200) });

/** Creates the user, profile and first session together, so no user exists without a profile. */
export async function signUp(db: Db, input: z.output<typeof signupInput>) {
  const passwordHash = await hashPassword(input.password);
  return withTransaction(db, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO users (email, password_hash) VALUES ($1, $2)
       ON CONFLICT (email) DO NOTHING RETURNING id`,
      [input.email, passwordHash],
    );
    const user = rows[0];
    if (!user) throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists.");
    const profile = await saveProfile(tx, user.id, input.profile);
    return { ...(await issueToken(tx, user.id, "session")), profile };
  });
}

// Checked when the email is unknown, so both failures take about the same time.
const dummyHash = hashPassword("not a real password");

export async function logIn(db: Db, input: z.output<typeof loginInput>) {
  const { rows } = await db.query<{ id: string; password_hash: string }>(
    "SELECT id, password_hash FROM users WHERE email = $1",
    [input.email],
  );
  const user = rows[0];
  const matches = await verifyPassword(input.password, user?.password_hash ?? (await dummyHash));
  if (!user || !matches) {
    throw new AppError(401, "BAD_CREDENTIALS", "Email or password is incorrect.");
  }
  return issueToken(db, user.id, "session");
}

/** Creates a fresh user for each automated-test call, as the brief requires. */
export async function createEvalUser(db: Db, input: z.output<typeof evalProfileInput>) {
  return withTransaction(db, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("INSERT INTO users (is_eval) VALUES (true) RETURNING id");
    const userId = rows[0]!.id;
    await saveProfile(tx, userId, {
      name: null,
      address: null,
      city: input.city,
      location: null,
      diet: input.diet,
      allergens: input.allergens,
      defaultBudget: input.budget ?? null,
    });
    return issueToken(tx, userId, "eval");
  });
}
