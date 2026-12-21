import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { withTransaction, type Db } from "../db/pool.js";
import { AppError } from "../http/errors.js";
import { requireProfile, type ProfileInput } from "../profile/profile.js";
import { emptyCart, lockCart, viewCart, type Cart } from "./cart.js";
import { getOrder } from "./orders.js";

const HIGH_VALUE = 2000;
const VALID_MINUTES = 10;

export const previewInput = z.strictObject({
  max_total: z.number().positive().optional().describe("Only a limit the user stated for this order, in rupees, such as 300 for 'under 300'. Not their usual budget"),
});
export const placeInput = z.strictObject({
  confirmation_id: z.string().trim().min(1).max(100).describe("The id from preview_order, used only after the user says yes"),
});

const newId = (prefix: string, bytes: number) => `${prefix}_${randomBytes(bytes).toString("hex")}`;

function deliverTo(profile: ProfileInput): string {
  return profile.address ? `${profile.address}, ${profile.city}` : `${profile.city} (no street address saved)`;
}

/** A hash of everything the user agrees to. If any of it changes, the confirmation stops working. */
function fingerprint(cart: Cart, profile: ProfileInput): string {
  const agreed = [
    cart.items.map((i) => [i.dish_id, i.quantity, i.unit_price]),
    cart.eta_minutes, cart.exclude_allergens,
    deliverTo(profile), profile.location, profile.diet, profile.allergens, profile.defaultBudget,
  ];
  return createHash("sha256").update(JSON.stringify(agreed)).digest("hex");
}

/** Why the user must be asked a second time. Empty for an ordinary order. */
function extraReasons(cart: Cart): string[] {
  const reasons: string[] = [];
  if (cart.total > HIGH_VALUE) reasons.push(`The total of ₹${cart.total} is above ₹${HIGH_VALUE}.`);
  if (cart.default_budget !== null && cart.total > cart.default_budget) {
    reasons.push(`The total of ₹${cart.total} is above the usual budget of ₹${cart.default_budget}.`);
  }
  return reasons;
}

/** Locks the cart and profile, and checks that the cart can be ordered right now. */
async function readyCart(tx: PoolClient, userId: string) {
  await lockCart(tx, userId);
  await tx.query("SELECT 1 FROM profiles WHERE user_id = $1 FOR SHARE", [userId]);
  const profile = await requireProfile(tx, userId);
  const cart = await viewCart(tx, userId, profile);
  if (!cart.items.length) throw new AppError(409, "CART_EMPTY", "The cart is empty.");
  const problem = cart.problems[0];
  if (problem) throw new AppError(409, problem.code, problem.message);
  return { cart, profile };
}

/** Creates a confirmation. Earlier unused ones are cancelled, so only the latest preview counts. */
async function createConfirmation(tx: PoolClient, userId: string, print: string, asksLeft: number) {
  await tx.query("DELETE FROM confirmations WHERE user_id = $1 AND order_id IS NULL", [userId]);
  const { rows } = await tx.query<{ confirmation_id: string; expires_at: Date }>(
    `INSERT INTO confirmations (id, user_id, fingerprint, asks_left, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5))
     RETURNING id AS confirmation_id, expires_at`,
    [newId("cnf", 12), userId, print, asksLeft, VALID_MINUTES],
  );
  return rows[0]!;
}

export async function previewOrder(db: Db, userId: string, input: z.output<typeof previewInput>) {
  return withTransaction(db, async (tx) => {
    const { cart, profile } = await readyCart(tx, userId);
    if (input.max_total !== undefined && cart.total > input.max_total) {
      throw new AppError(409, "OVER_LIMIT", `The total of ₹${cart.total} is above the limit of ₹${input.max_total} for this order.`);
    }
    const reasons = extraReasons(cart);
    const confirmation = await createConfirmation(tx, userId, fingerprint(cart, profile), reasons.length ? 1 : 0);
    return {
      ...confirmation,
      cart,
      deliver_to: deliverTo(profile),
      needs_second_confirmation: reasons.length > 0,
      warnings: reasons,
    };
  });
}

/**
 * Places the order only for a valid confirmation of exactly this cart. For a large or
 * over-budget order, the first call returns a new id instead, so the user is asked again.
 */
export async function placeOrder(db: Db, userId: string, input: z.output<typeof placeInput>) {
  return withTransaction(db, async (tx) => {
    // The cart lock makes simultaneous calls wait, so one confirmation can never give two orders.
    await lockCart(tx, userId);
    const { rows } = await tx.query<{ fingerprint: string; asks_left: number; expired: boolean; order_id: string | null }>(
      `SELECT fingerprint, asks_left, expires_at <= clock_timestamp() AS expired, order_id
       FROM confirmations WHERE id = $1 AND user_id = $2`,
      [input.confirmation_id, userId],
    );
    const confirmation = rows[0];
    if (!confirmation) {
      throw new AppError(409, "CONFIRMATION_INVALID", "This confirmation id is not valid. Call preview_order and ask the user again.");
    }
    if (confirmation.order_id) {
      throw new AppError(409, "CONFIRMATION_USED", `This confirmation was already used for order ${confirmation.order_id}.`);
    }
    if (confirmation.expired) {
      throw new AppError(409, "CONFIRMATION_EXPIRED", "This confirmation has expired. Call preview_order and ask the user again.");
    }
    const { cart, profile } = await readyCart(tx, userId);
    const print = fingerprint(cart, profile);
    if (print !== confirmation.fingerprint) {
      throw new AppError(409, "CART_CHANGED", "The cart or profile changed after the preview. Call preview_order and ask the user again.");
    }

    if (confirmation.asks_left > 0) {
      const next = await createConfirmation(tx, userId, print, confirmation.asks_left - 1);
      return {
        status: "needs_second_confirmation" as const,
        message: `Not ordered yet. ${extraReasons(cart).join(" ")} Ask the user again, and place the order with the new id only after a clear yes.`,
        ...next,
      };
    }

    const orderId = newId("ord", 8);
    await tx.query(
      `INSERT INTO orders (id, user_id, restaurant_id, total, deliver_to, prep_minutes, travel_minutes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [orderId, userId, cart.restaurant!.id, cart.total, deliverTo(profile), cart.prep_minutes, cart.travel_minutes],
    );
    await tx.query(
      `INSERT INTO order_items (order_id, dish_id, name, unit_price, quantity)
       SELECT $1, i.dish_id, d.name, d.price, i.quantity
       FROM cart_items i JOIN dishes d ON d.id = i.dish_id WHERE i.user_id = $2`,
      [orderId, userId],
    );
    await tx.query("UPDATE confirmations SET order_id = $2 WHERE id = $1", [input.confirmation_id, orderId]);
    await emptyCart(tx, userId);
    return { status: "placed" as const, order: await getOrder(tx, userId, orderId) };
  });
}
