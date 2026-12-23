import type { Queryable } from "../db/pool.js";
import type { ProfileInput } from "../profile/profile.js";
import { DISH_WITH_RESTAURANT, findProblems, type DishWithRestaurant } from "./cart.js";

const RECENT_ORDERS = 50;

/**
 * What this user orders most often: the same dishes in the same quantities. On a tie, the latest wins.
 * Prices and problems are today's, because the menu, the restaurant or the user's allergies may have
 * changed since. Null if the user has never completed an order.
 */
export async function usualOrder(db: Queryable, userId: string, profile: ProfileInput) {
  const { rows: orders } = await db.query<{ items: { dish_id: string; quantity: number }[] }>(
    `SELECT json_agg(json_build_object('dish_id', i.dish_id, 'quantity', i.quantity) ORDER BY i.dish_id) AS items
     FROM orders o JOIN order_items i ON i.order_id = o.id
     WHERE o.user_id = $1 AND o.cancelled_at IS NULL
     GROUP BY o.id ORDER BY o.placed_at DESC LIMIT ${RECENT_ORDERS}`,
    [userId],
  );
  // Newest first, and sorting keeps that order between equals.
  const [usual] = [...Map.groupBy(orders, (o) => JSON.stringify(o.items)).values()].sort((a, b) => b.length - a.length);
  if (!usual) return null;

  const basket = usual[0]!.items;
  const { rows } = await db.query<DishWithRestaurant>(
    `SELECT ${DISH_WITH_RESTAURANT} FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
     WHERE d.id = ANY($1) ORDER BY d.id`,
    [basket.map((item) => item.dish_id)],
  );
  const items = rows.map((row) => ({
    dish_id: row.dish_id,
    name: row.name,
    quantity: basket.find((item) => item.dish_id === row.dish_id)!.quantity,
    unit_price: row.price,
  }));
  return {
    times_ordered: usual.length,
    restaurant: { id: rows[0]!.restaurant_id, name: rows[0]!.restaurant_name },
    items,
    total: items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0),
    problems: rows.flatMap((row) => findProblems(row, profile, [])),
  };
}
export type UsualOrder = NonNullable<Awaited<ReturnType<typeof usualOrder>>>;
