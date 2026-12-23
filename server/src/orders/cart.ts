import type { PoolClient } from "pg";
import { z } from "zod";
import { withTransaction, type Db, type Queryable } from "../db/pool.js";
import { AppError } from "../http/errors.js";
import { deliveryPoint } from "../profile/delivery-point.js";
import { requireProfile, type ProfileInput } from "../profile/profile.js";
import { normaliseAllergens } from "../rules/allergens.js";
import { etaMinutes, travelMinutes, type Point } from "../rules/delivery.js";
import { findConflict, type DishFacts } from "../rules/dish-safety.js";

const MAX_QUANTITY = 50;

export const addToCartInput = z.strictObject({
  dish_id: z.string().trim().toUpperCase().regex(/^D\d{4}$/, "Use a dish id such as D0001"),
  quantity: z.number().int().min(0).max(MAX_QUANTITY).default(1),
  mode: z
    .enum(["add", "set"])
    .default("add")
    .describe("'add' adds to the current quantity. 'set' replaces it; set 0 to remove the dish"),
  exclude_allergens: z
    .array(z.string().max(50))
    .max(30)
    .default([])
    .describe("Allergens to avoid for this whole order, as well as those in the profile"),
  replace_cart: z.boolean().default(false).describe("Empty the cart first, to switch restaurant"),
});

interface CartRow extends DishFacts, Point {
  dish_id: string;
  quantity: number;
  price: number;
  prep_minutes: number;
  spice_level: number;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  cuisine: string;
  is_open: boolean;
}

export type DishWithRestaurant = Omit<CartRow, "quantity">;

export const DISH_WITH_RESTAURANT = `
  d.id AS dish_id, d.name, d.veg_type, d.jain_friendly, d.allergens, d.price, d.prep_minutes, d.spice_level,
  r.id AS restaurant_id, r.name AS restaurant_name, r.city, r.cuisine, r.is_open, r.lat, r.lng`;

/** Every reason this dish cannot be ordered now. Used when adding, viewing, previewing and placing. */
export function findProblems(row: DishWithRestaurant, profile: ProfileInput, excluded: readonly string[]) {
  const problems: { code: string; message: string; dish_id: string }[] = [];
  const add = (code: string, message: string) => problems.push({ code, message, dish_id: row.dish_id });
  const conflict = findConflict(row, { diet: profile.diet, allergens: [...profile.allergens, ...excluded] });
  if (conflict) add(conflict.code, conflict.message);
  if (!row.is_open) add("RESTAURANT_CLOSED", `${row.restaurant_name} is closed and cannot take orders.`);
  const { city } = deliveryPoint(profile);
  if (row.city !== city) add("OUT_OF_AREA", `${row.restaurant_name} is in ${row.city} and does not deliver to ${city}.`);
  return problems;
}

/** Locks the user's cart, so two requests at the same moment are handled one after the other. */
export async function lockCart(tx: PoolClient, userId: string): Promise<void> {
  await tx.query("INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [userId]);
  await tx.query("SELECT 1 FROM carts WHERE user_id = $1 FOR UPDATE", [userId]);
}

/** Call with the cart locked. The cart row stays, because waiting requests hold on to it. */
export async function emptyCart(tx: PoolClient, userId: string): Promise<void> {
  await tx.query("DELETE FROM cart_items WHERE user_id = $1", [userId]);
}

export async function clearCart(db: Db, userId: string): Promise<void> {
  await withTransaction(db, async (tx) => {
    await lockCart(tx, userId);
    await emptyCart(tx, userId);
  });
}

/** The cart with current prices, and anything that would stop it from being ordered. */
export async function viewCart(db: Queryable, userId: string, profile: ProfileInput) {
  const { rows } = await db.query<CartRow & { exclude_allergens: string[] }>(
    `SELECT ${DISH_WITH_RESTAURANT}, i.quantity, c.exclude_allergens
     FROM cart_items i
     JOIN carts c ON c.user_id = i.user_id
     JOIN dishes d ON d.id = i.dish_id
     JOIN restaurants r ON r.id = d.restaurant_id
     WHERE i.user_id = $1 ORDER BY i.added_at, d.id`,
    [userId],
  );
  const first = rows[0];
  const excluded = first?.exclude_allergens ?? [];
  const total = rows.reduce((sum, row) => sum + row.price * row.quantity, 0);
  const prep_minutes = Math.max(0, ...rows.map((row) => row.prep_minutes));
  const travel_minutes = first ? travelMinutes(first, deliveryPoint(profile).point) : 0;
  return {
    restaurant: first
      ? { id: first.restaurant_id, name: first.restaurant_name, cuisine: first.cuisine, is_open: first.is_open }
      : null,
    items: rows.map((row) => ({
      dish_id: row.dish_id,
      name: row.name,
      quantity: row.quantity,
      unit_price: row.price,
      line_total: row.price * row.quantity,
      veg_type: row.veg_type,
      spice_level: row.spice_level,
      allergens: row.allergens,
    })),
    total,
    prep_minutes,
    travel_minutes,
    eta_minutes: first ? etaMinutes([prep_minutes], travel_minutes) : null,
    default_budget: profile.defaultBudget,
    remaining_budget: profile.defaultBudget === null ? null : profile.defaultBudget - total,
    exclude_allergens: excluded,
    problems: rows.flatMap((row) => findProblems(row, profile, excluded)),
  };
}
export type Cart = Awaited<ReturnType<typeof viewCart>>;

export async function addToCart(db: Db, userId: string, input: z.output<typeof addToCartInput>): Promise<Cart> {
  return withTransaction(db, async (tx) => {
    const profile = await requireProfile(tx, userId);
    await lockCart(tx, userId);
    if (input.replace_cart) await emptyCart(tx, userId);
    const cart = await viewCart(tx, userId, profile);
    const current = cart.items.find((item) => item.dish_id === input.dish_id)?.quantity ?? 0;
    const quantity = input.mode === "set" ? input.quantity : current + input.quantity;

    // Taking food out is always allowed, even if the dish is no longer safe or available.
    if (quantity === 0) {
      await tx.query("DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2", [userId, input.dish_id]);
      return viewCart(tx, userId, profile);
    }
    if (quantity > MAX_QUANTITY) {
      throw new AppError(409, "TOO_MANY", `At most ${MAX_QUANTITY} of one dish can be ordered.`);
    }

    const { rows } = await tx.query<DishWithRestaurant>(
      `SELECT ${DISH_WITH_RESTAURANT} FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE d.id = $1`,
      [input.dish_id],
    );
    const dish = rows[0];
    if (!dish) throw new AppError(404, "DISH_NOT_FOUND", `There is no dish ${input.dish_id}.`);

    // Limits given for an earlier cart do not carry over to a new one.
    const kept = cart.items.length ? cart.exclude_allergens : [];
    const excluded = [...new Set([...kept, ...normaliseAllergens(input.exclude_allergens)])].sort();
    const problem = findProblems(dish, profile, excluded)[0];
    if (problem) throw new AppError(409, problem.code, problem.message);
    if (cart.restaurant && cart.restaurant.id !== dish.restaurant_id) {
      throw new AppError(
        409,
        "DIFFERENT_RESTAURANT",
        `The cart has food from ${cart.restaurant.name}. Ask the user, then use replace_cart to start again with ${dish.restaurant_name}.`,
      );
    }

    await tx.query("UPDATE carts SET exclude_allergens = $2 WHERE user_id = $1", [userId, excluded]);
    await tx.query(
      `INSERT INTO cart_items (user_id, dish_id, quantity) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [userId, input.dish_id, quantity],
    );
    return viewCart(tx, userId, profile);
  });
}
