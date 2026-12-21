export const STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof STATUSES)[number] | "CANCELLED";

export interface OrderTiming {
  placed_at: Date;
  cancelled_at: Date | null;
  prep_minutes: number;
  travel_minutes: number;
}

/**
 * The order simulator. Each stage starts a fixed time after the order is placed, so the status
 * is worked out from the clock. No background job is needed, and a server restart loses nothing.
 */
export function orderProgress(order: OrderTiming, now: Date) {
  const startsAfter = [0, 1, 2, order.prep_minutes, order.prep_minutes + order.travel_minutes];
  const until = order.cancelled_at ?? now;
  const history: { status: OrderStatus; at: Date }[] = STATUSES.map((status, i) => ({
    status,
    at: new Date(order.placed_at.getTime() + startsAfter[i]! * 60_000),
  })).filter((step) => step.at <= until);
  if (order.cancelled_at) history.push({ status: "CANCELLED", at: order.cancelled_at });

  const status = history.at(-1)?.status ?? "PLACED";
  const finished = status === "DELIVERED" || status === "CANCELLED";
  const delivered = order.placed_at.getTime() + startsAfter.at(-1)! * 60_000;
  return {
    status,
    history,
    minutes_left: finished ? 0 : Math.ceil((delivered - now.getTime()) / 60_000),
    // Once cooking starts, the food cannot be taken back.
    can_cancel: status === "PLACED" || status === "ACCEPTED",
  };
}
