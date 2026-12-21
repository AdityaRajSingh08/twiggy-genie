import { z } from "zod";
import type { Queryable } from "../db/pool.js";
import { normaliseAllergens } from "../rules/allergens.js";
import { cityCentre, distanceKm, findCity } from "../rules/delivery.js";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

const allergens = z.array(z.string().max(50)).max(30).transform(normaliseAllergens);
const budget = z.number().int().positive().max(100_000);
const text = (max: number) => z.string().trim().min(1).max(max);
// "Bangalore" is saved as "Bengaluru". Cities Twiggy does not serve are kept as typed.
const city = text(80).transform((name) => findCity(name) ?? name);
const MAX_KM_FROM_CENTRE = 40;

/** Strict: unknown fields are rejected, so a misspelt "alergens" is never silently ignored. */
export const profileInput = z
  .strictObject({
    name: text(100).nullable().default(null),
    address: text(300).nullable().default(null),
    city: city.nullable().default(null),
    location: z
      .strictObject({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
      .nullable()
      .default(null),
    diet: z.enum(DIETS),
    allergens,
    defaultBudget: budget.nullable().default(null),
  })
  .refine(
    ({ city, location }) => {
      const served = city && findCity(city);
      return !location || !served || distanceKm(cityCentre(served), location) <= MAX_KM_FROM_CENTRE;
    },
    { path: ["location"], error: "This location is not in the chosen city" },
  );
export type ProfileInput = z.output<typeof profileInput>;

/** The body the contest's automated tests send, with the exact field names from the brief. */
export const evalProfileInput = z.object({
  diet: z.enum(DIETS),
  allergens: allergens.default([]),
  city,
  budget: budget.nullish(),
});

const COLUMNS = `name, address, city, diet,
  CASE WHEN lat IS NULL THEN NULL ELSE json_build_object('lat', lat, 'lng', lng) END AS location,
  allergens, default_budget AS "defaultBudget"`;

export async function saveProfile(db: Queryable, userId: string, p: ProfileInput): Promise<ProfileInput> {
  const { rows } = await db.query<ProfileInput>(
    `INSERT INTO profiles (user_id, name, address, city, diet, allergens, default_budget, lat, lng)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (user_id) DO UPDATE SET
       name = EXCLUDED.name, address = EXCLUDED.address, city = EXCLUDED.city,
       diet = EXCLUDED.diet, allergens = EXCLUDED.allergens,
       default_budget = EXCLUDED.default_budget, lat = EXCLUDED.lat, lng = EXCLUDED.lng, updated_at = now()
     RETURNING ${COLUMNS}`,
    [userId, p.name, p.address, p.city, p.diet, p.allergens, p.defaultBudget, p.location?.lat ?? null, p.location?.lng ?? null],
  );
  return rows[0]!;
}

export async function getProfile(db: Queryable, userId: string): Promise<ProfileInput | null> {
  const { rows } = await db.query<ProfileInput>(`SELECT ${COLUMNS} FROM profiles WHERE user_id = $1`, [userId]);
  return rows[0] ?? null;
}

/** Every user is created with a profile, so a missing one is a bug, not a user mistake. */
export async function requireProfile(db: Queryable, userId: string): Promise<ProfileInput> {
  const profile = await getProfile(db, userId);
  if (!profile) throw new Error(`User ${userId} has no profile`);
  return profile;
}
