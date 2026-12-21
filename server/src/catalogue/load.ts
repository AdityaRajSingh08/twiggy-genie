import { readFile } from "node:fs/promises";
import { z } from "zod";
import { withTransaction, type Db } from "../db/pool.js";
import { CITIES } from "../rules/delivery.js";

const DATA = new URL("../../data/", import.meta.url);
export const CUISINES = [
  "Biryani", "Chinese", "Desserts", "Healthy", "North Indian", "Seafood", "South Indian", "Street Food",
] as const;

const restaurantRow = z.strictObject({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.enum(CITIES),
  cuisine: z.enum(CUISINES),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});
const dishRow = z.strictObject({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string(),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  // An unexpected label stops the load, so it can never be skipped by the allergen check.
  allergens: z.array(z.enum(["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"])),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

async function readRows<T>(file: string, row: z.ZodType<T>): Promise<T[]> {
  return z.array(row).parse(JSON.parse(await readFile(new URL(file, DATA), "utf8")));
}

/** Loads the official dataset. Safe to run on every start: existing rows are updated in place. */
export async function loadCatalogue(db: Db): Promise<{ restaurants: number; dishes: number }> {
  const restaurants = await readRows("restaurants.json", restaurantRow);
  const dishes = await readRows("dishes.json", dishRow);
  await withTransaction(db, async (tx) => {
    await tx.query(
      `INSERT INTO restaurants
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(
         id text, name text, city text, cuisine text, description text, lat float8, lng float8,
         rating real, open_hours text, is_open boolean, price_band smallint)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name, city = EXCLUDED.city, cuisine = EXCLUDED.cuisine,
         description = EXCLUDED.description, lat = EXCLUDED.lat, lng = EXCLUDED.lng,
         rating = EXCLUDED.rating, open_hours = EXCLUDED.open_hours,
         is_open = EXCLUDED.is_open, price_band = EXCLUDED.price_band`,
      [JSON.stringify(restaurants)],
    );
    await tx.query(
      `INSERT INTO dishes
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS d(
         id text, restaurant_id text, name text, veg_type text, jain_friendly boolean,
         spice_level smallint, allergens text[], price integer, prep_minutes integer, rating real)
       ON CONFLICT (id) DO UPDATE SET
         restaurant_id = EXCLUDED.restaurant_id, name = EXCLUDED.name, veg_type = EXCLUDED.veg_type,
         jain_friendly = EXCLUDED.jain_friendly, spice_level = EXCLUDED.spice_level,
         allergens = EXCLUDED.allergens, price = EXCLUDED.price,
         prep_minutes = EXCLUDED.prep_minutes, rating = EXCLUDED.rating`,
      [JSON.stringify(dishes)],
    );
  });
  return { restaurants: restaurants.length, dishes: dishes.length };
}
