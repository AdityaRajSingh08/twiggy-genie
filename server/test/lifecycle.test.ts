import { describe, expect, it } from "vitest";
import { orderProgress } from "../src/orders/lifecycle.js";

const placed_at = new Date("2026-12-22T12:00:00Z");
const order = { placed_at, cancelled_at: null, prep_minutes: 15, travel_minutes: 10 };
const after = (minutes: number) => new Date(placed_at.getTime() + minutes * 60_000);

describe("order simulator", () => {
  it.each([
    [0, "PLACED", true, 25],
    [1, "ACCEPTED", true, 24],
    [2, "PREPARING", false, 23],
    [14.9, "PREPARING", false, 11],
    [15, "OUT_FOR_DELIVERY", false, 10],
    [25, "DELIVERED", false, 0],
    [9999, "DELIVERED", false, 0],
  ])("after %d minutes it is %s", (minutes, status, can_cancel, minutes_left) => {
    expect(orderProgress(order, after(minutes))).toMatchObject({ status, can_cancel, minutes_left });
  });
  it("records every stage in order", () => {
    expect(orderProgress(order, after(30)).history.map((h) => h.status))
      .toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });
  it("stops moving once cancelled", () => {
    const progress = orderProgress({ ...order, cancelled_at: after(1.5) }, after(60));
    expect(progress).toMatchObject({ status: "CANCELLED", can_cancel: false, minutes_left: 0 });
    expect(progress.history.map((h) => h.status)).toEqual(["PLACED", "ACCEPTED", "CANCELLED"]);
  });
});
