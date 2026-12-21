import { describe, expect, it } from "vitest";
import { normaliseAllergens } from "../src/rules/allergens.js";
import { distanceKm, etaMinutes, findCity, travelMinutes } from "../src/rules/delivery.js";
import { findConflict, type DishFacts } from "../src/rules/dish-safety.js";
import type { Diet } from "../src/profile/profile.js";

const dish = (change: Partial<DishFacts> = {}): DishFacts =>
  ({ name: "Test Dish", veg_type: "veg", jain_friendly: false, allergens: [], ...change });

describe("allergen names", () => {
  it.each([
    [["Peanuts"], ["peanut"]],
    [["groundnut"], ["peanut"]],
    [["Tree Nuts"], ["tree_nut"]],
    [["cashews"], ["tree_nut"]],
    [["nuts"], ["peanut", "tree_nut"]],
    [["milk", "dairy"], ["dairy"]],
    [["prawns"], ["shellfish"]],
    [["seafood"], ["fish", "shellfish"]],
    [["Gluten-free"], ["gluten"]],
    [["none", " "], []],
    [["Sesame"], ["sesame"]],
  ])("%j becomes %j", (input, expected) => expect(normaliseAllergens(input)).toEqual(expected));
});

describe("dish safety", () => {
  const plainVeg = dish();
  const jainVeg = dish({ jain_friendly: true });
  const egg = dish({ veg_type: "egg" });
  const meat = dish({ veg_type: "nonveg" });
  it.each<[Diet, boolean[]]>([
    ["jain", [false, true, false, false]],
    ["veg", [true, true, false, false]],
    ["eggetarian", [true, true, true, false]],
    ["nonveg", [true, true, true, true]],
  ])("%s allows the right dish types", (diet, expected) => {
    expect([plainVeg, jainVeg, egg, meat].map((d) => findConflict(d, { diet, allergens: [] }) === null)).toEqual(expected);
  });

  it("blocks a labelled allergen", () => {
    expect(findConflict(dish({ allergens: ["peanut"] }), { diet: "veg", allergens: ["peanut"] })?.code).toBe("ALLERGEN_CONFLICT");
  });
  it("blocks Fish Fry for a fish allergy, although the dataset lists no allergens for it", () => {
    const fishFry = dish({ name: "Fish Fry (Large)", veg_type: "nonveg" });
    expect(findConflict(fishFry, { diet: "nonveg", allergens: ["fish"] })?.code).toBe("ALLERGEN_CONFLICT");
  });
  it("blocks every dish for an allergy the data says nothing about", () => {
    expect(findConflict(dish(), { diet: "veg", allergens: ["sesame"] })?.code).toBe("ALLERGEN_UNKNOWN");
  });
});

describe("delivery time", () => {
  it("measures a known distance: central Pune to central Mumbai is about 120 km", () => {
    const km = distanceKm({ lat: 18.5204, lng: 73.8567 }, { lat: 19.076, lng: 72.8777 });
    expect(km).toBeGreaterThan(117);
    expect(km).toBeLessThan(123);
  });
  it("takes 24 minutes for 10 km at 25 km/h, rounded up", () => {
    expect(travelMinutes({ lat: 0, lng: 0 }, { lat: 9.99 / 111.195, lng: 0 })).toBe(24);
    expect(travelMinutes({ lat: 1, lng: 1 }, { lat: 1, lng: 1 })).toBe(0);
  });
  it("waits for the slowest dish, not the sum of all dishes", () => {
    expect(etaMinutes([10, 25, 15], 12)).toBe(37);
  });
  it("knows old city names", () => {
    expect([" bangalore ", "New Delhi", "PUNE", "Kolkata"].map(findCity)).toEqual(["Bengaluru", "Delhi", "Pune", null]);
  });
});
