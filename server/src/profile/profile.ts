import { z } from "zod";
import type { Queryable } from "../db/pool.js";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;

// Spelling is only tidied here. Matching names such as "peanut" and "groundnut" will be
// added with the official dataset, once its allergen names are known.
const allergens = z
  .array(z.string().trim().toLowerCase().min(1).max(50))
  .max(30)
  .transform((list) => [...new Set(list)].sort());
const budget = z.number().int().positive().max(100_000);
const text = (max: number) => z.string().trim().min(1).max(max);

/** Strict: unknown fields are rejected, so a misspelt "alergens" is never silently ignored. */
export const profileInput = z.strictObject({
  name: text(100).nullable().default(null),
  address: text(300).nullable().default(null),
  city: text(80).nullable().default(null),
  diet: z.enum(DIETS),
  allergens,
  defaultBudget: budget.nullable().default(null),
});
export type ProfileInput = z.output<typeof profileInput>;

/** The body the contest's automated tests send, with the exact field names from the brief. */
export const evalProfileInput = z.object({
  diet: z.enum(DIETS),
  allergens: allergens.default([]),
  city: text(80),
  budget: budget.nullish(),
});

const COLUMNS = `name, address, city, diet, allergens, default_budget AS "defaultBudget"`;

export async function saveProfile(db: Queryable, userId: string, p: ProfileInput): Promise<ProfileInput> {
  const { rows } = await db.query<ProfileInput>(
    `INSERT INTO profiles (user_id, name, address, city, diet, allergens, default_budget)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id) DO UPDATE SET
       name = EXCLUDED.name, address = EXCLUDED.address, city = EXCLUDED.city,
       diet = EXCLUDED.diet, allergens = EXCLUDED.allergens,
       default_budget = EXCLUDED.default_budget, updated_at = now()
     RETURNING ${COLUMNS}`,
    [userId, p.name, p.address, p.city, p.diet, p.allergens, p.defaultBudget],
  );
  return rows[0]!;
}

export async function getProfile(db: Queryable, userId: string): Promise<ProfileInput | null> {
  const { rows } = await db.query<ProfileInput>(`SELECT ${COLUMNS} FROM profiles WHERE user_id = $1`, [userId]);
  return rows[0] ?? null;
}
