import { withTransaction, type Db, type Queryable } from "../db/pool.js";
import { AppError } from "../http/errors.js";
import { orderProgress, type OrderTiming } from "./lifecycle.js";

interface OrderRow extends OrderTiming {
  id: string;
  total: number;
  deliver_to: string;
  restaurant: { id: string; name: string };
  items: { dish_id: string; name: string; unit_price: number; quantity: number }[];
  now: Date;
}

const SELECT_ORDERS = `
  SELECT o.id, o.total, o.deliver_to, o.prep_minutes, o.travel_minutes, o.placed_at, o.cancelled_at,
         clock_timestamp() AS now,
         json_build_object('id', r.id, 'name', r.name) AS restaurant,
         (SELECT json_agg(json_build_object('dish_id', i.dish_id, 'name', i.name,
                 'unit_price', i.unit_price, 'quantity', i.quantity) ORDER BY i.dish_id)
          FROM order_items i WHERE i.order_id = o.id) AS items
  FROM orders o JOIN restaurants r ON r.id = o.restaurant_id`;

function present(row: OrderRow) {
  return {
    order_id: row.id,
    restaurant: row.restaurant,
    items: row.items,
    total: row.total,
    deliver_to: row.deliver_to,
    placed_at: row.placed_at,
    ...orderProgress(row, row.now),
  };
}

/** Another user's order gives the same answer as a missing one, so ids reveal nothing. */
export async function getOrder(db: Queryable, userId: string, orderId: string) {
  const { rows } = await db.query<OrderRow>(`${SELECT_ORDERS} WHERE o.id = $1 AND o.user_id = $2`, [orderId, userId]);
  if (!rows[0]) throw new AppError(404, "ORDER_NOT_FOUND", `You have no order ${orderId}.`);
  return present(rows[0]);
}

export async function listOrders(db: Queryable, userId: string) {
  const { rows } = await db.query<OrderRow>(`${SELECT_ORDERS} WHERE o.user_id = $1 ORDER BY o.placed_at DESC LIMIT 20`, [userId]);
  return rows.map(present);
}

export async function cancelOrder(db: Db, userId: string, orderId: string) {
  return withTransaction(db, async (tx) => {
    await tx.query("SELECT 1 FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE", [orderId, userId]);
    const order = await getOrder(tx, userId, orderId);
    if (!order.can_cancel) {
      throw new AppError(409, "CANNOT_CANCEL", `This order is ${order.status} and can no longer be cancelled.`);
    }
    await tx.query("UPDATE orders SET cancelled_at = clock_timestamp() WHERE id = $1", [orderId]);
    return getOrder(tx, userId, orderId);
  });
}
