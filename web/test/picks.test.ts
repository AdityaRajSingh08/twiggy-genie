import assert from "node:assert/strict";
import { test } from "node:test";
import { picksIn } from "../src/picks.ts";

const dish = (id: string, name: string, price: number) => ({ id, name, price, veg_type: "veg", spice_level: 1, eta_minutes: 20 });
const search = {
  restaurants: [
    { name: "Desi Cafe 55", top_dishes: [dish("D1", "Fruit Custard", 100), dish("D2", "Rasmalai", 148)] },
    { name: "Dosa Junction 7", top_dishes: [dish("D3", "Rasmalai (Large)", 190), dish("D4", "Fruit Custard", 1000)] },
  ],
  alternatives: [{ ...dish("D5", "Dabeli", 92), restaurant_name: "Royal Co 19" }],
};

test("offers exactly the dishes the reply names, in its order", () => {
  const picks = picksIn("Rasmalai (Large) for ₹190, Dabeli for ₹92 or Fruit Custard for ₹100?", [null, search]);
  assert.deepEqual(picks.map((d) => [d.id, d.restaurant_name]), [["D3", "Dosa Junction 7"], ["D5", "Royal Co 19"], ["D1", "Desi Cafe 55"]]);
});
test("a dish no tool returned gets no card", () => {
  assert.deepEqual(picksIn("How about Veg Biryani for ₹100?", [search]), []);
});
