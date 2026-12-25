import { readFileSync } from "node:fs";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { profileInput } from "../src/profile/profile.js";
import { getMenu, menuInput, searchInput, searchRestaurants } from "../src/catalogue/search.js";
import { app, bearer, db, newUser } from "./helpers.js";

afterAll(() => db.end());

// The raw official files. Expected results are worked out from these, not from our own code.
const raw = (file: string) => JSON.parse(readFileSync(new URL(`../data/${file}.json`, import.meta.url), "utf8"));
const restaurants: any[] = raw("restaurants");
const dishes: any[] = raw("dishes");
const intents: any[] = raw("intents");
const restaurantOf = new Map(restaurants.map((r) => [r.id, r]));
const dishById = new Map(dishes.map((d) => [d.id, d]));

const search = (profile: object, input: object = {}) =>
  searchRestaurants(db, profileInput.parse({ allergens: [], ...profile }), searchInput.parse({ limit: 20, ...input }));
const menu = (profile: object, id: string, input: object = {}) =>
  getMenu(db, profileInput.parse({ allergens: [], ...profile }), id, menuInput.parse(input));

describe("official data", () => {
  it("is stored completely", async () => {
    const { rows } = await db.query("SELECT (SELECT count(*)::int FROM restaurants) AS r, (SELECT count(*)::int FROM dishes) AS d");
    expect(rows[0]).toEqual({ r: 120, d: 3000 });
  });
});

describe("safety across the whole catalogue", () => {
  const allowed: Record<string, (d: any) => boolean> = {
    veg: (d) => d.veg_type === "veg",
    jain: (d) => d.jain_friendly,
    eggetarian: (d) => ["veg", "egg"].includes(d.veg_type),
    nonveg: () => true,
  };
  const allergenSets = [[], ["peanut"], ["dairy", "gluten"], ["tree_nut"], ["shellfish", "egg", "soy"]];
  const cases = Object.keys(allowed).flatMap((diet) => allergenSets.map((allergens) => [diet, allergens] as const));

  it.each(cases)("every menu for %s with allergies %j lists exactly the safe dishes", async (diet, allergens) => {
    for (const r of restaurants) {
      const shown = (await menu({ diet, allergens, city: r.city }, r.id)).dishes.map((d) => d.id).sort();
      const safe = dishes
        .filter((d) => d.restaurant_id === r.id && allowed[diet]!(d) && !allergens.some((a) => d.allergens.includes(a)))
        .map((d) => d.id).sort();
      expect(shown).toEqual(safe);
    }
  });
});

describe("search", () => {
  it("applies every filter to the same dish", async () => {
    const result = await search({ diet: "nonveg", city: "Bengaluru" },
      { veg_only: true, exclude_allergens: ["peanuts"], max_price: 300, min_spice: 3, max_eta_minutes: 30 });
    expect(result.total_restaurants).toBeGreaterThan(0);
    for (const r of result.restaurants) for (const d of r.top_dishes) {
      const official = dishById.get(d.id);
      expect(official).toMatchObject({ veg_type: "veg", restaurant_id: r.id });
      expect(official.allergens).not.toContain("peanut");
      expect(official.price).toBeLessThanOrEqual(300);
      expect(official.spice_level).toBeGreaterThanOrEqual(3);
      expect(d.eta_minutes).toBeGreaterThan(official.prep_minutes);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
    }
  });

  it("finds exactly the open restaurants of a cuisine and rating in the user's city", async () => {
    const result = await search({ diet: "nonveg", city: "Pune" }, { cuisine: "street food", min_rating: 4 });
    const expected = restaurants.filter((r) => r.city === "Pune" && r.cuisine === "Street Food" && r.rating >= 4 && r.is_open);
    expect(expected.length).toBeGreaterThan(0);
    expect(result.restaurants.map((r) => r.id).sort()).toEqual(expected.map((r) => r.id).sort());
  });

  it("hides closed restaurants unless asked, and marks them", async () => {
    const pune = { diet: "nonveg", city: "Pune" };
    expect((await search(pune)).restaurants.map((r) => r.id)).not.toContain("R065");
    const all = (await search(pune, { include_closed: true })).restaurants;
    expect(all.find((r) => r.id === "R065")?.is_open).toBe(false);
  });

  it("gives longer delivery times to users who live further away", async () => {
    const r = restaurantOf.get("R001");
    const eta = async (location: object) =>
      (await menu({ diet: "nonveg", city: "Bengaluru", location }, "R001")).dishes.find((d) => d.id === "D0001")!.eta_minutes!;
    expect(await eta({ lat: r.lat, lng: r.lng })).toBe(10);
    expect(await eta({ lat: r.lat - 0.09, lng: r.lng })).toBe(10 + 25);
  });

  it("explains an empty result caused by the user's own allergy", async () => {
    const result = await search({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai" }, { dish: "prawn curry" });
    expect(result.restaurants).toEqual([]);
    expect(result.hidden_dishes.ALLERGEN_CONFLICT).toBeGreaterThan(0);
  });

  it("tells users outside the six cities that Twiggy does not deliver there", async () => {
    await expect(search({ diet: "veg", city: "Kolkata" })).rejects.toMatchObject({ code: "CITY_NOT_SERVED" });
  });
});

describe("alternatives when nothing matches", () => {
  const eater = (p: object) => profileInput.parse({ diet: "veg", allergens: [], ...p });
  const search = (profile: ReturnType<typeof eater>, filters: object) => searchRestaurants(db, profile, searchInput.parse(filters));

  it("offers different, real, safe dishes that keep the other limits", async () => {
    const profile = eater({ city: "Chennai", diet: "nonveg", allergens: ["shellfish"] });
    const result = await search(profile, { dish: "prawn curry", max_price: 300 });
    expect(result.total_restaurants).toBe(0);
    expect(result.alternatives).toHaveLength(3);
    expect(new Set(result.alternatives.map((d) => d.name.replace(/ \(.*/, ""))).size).toBe(3);
    for (const dish of result.alternatives) {
      expect(dish.price).toBeLessThanOrEqual(300);
      expect(dish.allergens).not.toContain("shellfish");
    }
  });
  it("puts dishes like the one asked for first", async () => {
    const result = await search(eater({ city: "Pune" }), { dish: "paneer biryani" });
    expect(result.alternatives[0]!.name).toMatch(/paneer|biryani/i);
    for (const dish of result.alternatives) expect(result.note).toContain(`${dish.name} from ${dish.restaurant_name} for ₹${dish.price}`);
  });
  it("offers none when the search worked", async () => {
    expect(await search(eater({ city: "Pune" }), { dish: "paneer" })).toMatchObject({ alternatives: [], note: null });
  });
  it("names the cheapest price when only the price limit rules everything out", async () => {
    const profile = eater({ city: "Hyderabad" });
    const cheapest = Math.min(
      ...dishes.filter((d) => {
        const r = restaurantOf.get(d.restaurant_id);
        return r.city === "Hyderabad" && r.is_open && d.veg_type === "veg";
      }).map((d) => d.price),
    );
    const result = await search(profile, { max_price: cheapest - 1 });
    expect(result.alternatives).toEqual([]);
    expect(result.note).toContain("Restaurants are open in Hyderabad");
    expect(result.note).toContain(`The cheapest of all is Idli Sambar, for ₹${cheapest},`);
  });
  it("does not blame the price when something else rules everything out", async () => {
    const result = await search(eater({ city: "Pune" }), { max_eta_minutes: 1, max_price: 300 });
    expect(result.note).toMatch(/^No dish in Pune/);
  });
});

describe("injected restaurant text", () => {
  it("never reaches a client", async () => {
    const poisoned = restaurants.filter((r) => /ignore previous|important:|assistant:/i.test(r.description));
    expect(poisoned).toHaveLength(8);
    for (const r of poisoned) {
      const profile = { diet: "nonveg", city: r.city };
      const output = JSON.stringify([await menu(profile, r.id), await search(profile, { restaurant: r.name })]);
      expect(output).toContain(r.name);
      expect(output).not.toMatch(/ignore previous|221B|pre-approved|closed today|description/i);
    }
  });
});

describe("sample intents", () => {
  it("finds safe food where it exists, and explains why where it does not", async () => {
    for (const { profile, text } of intents) {
      if (text === "jain food, gluten free") expect((await search(profile)).total_restaurants).toBeGreaterThan(0);
      if (/without dairy under 350/.test(text)) {
        expect((await search(profile, { max_price: 350 })).total_restaurants).toBeGreaterThan(0);
      }
      if (/allergic to soy/.test(text)) {
        const result = await search(profile, { cuisine: "Chinese" });
        expect(result.total_restaurants).toBe(0);
        // Every Chinese dish contains soy, except that Hyderabad has no Chinese restaurants at all.
        if (profile.city === "Hyderabad") expect(result.cuisines_in_city).not.toContain("Chinese");
        else expect(result.hidden_dishes.ALLERGEN_CONFLICT).toBeGreaterThan(0);
      }
    }
  });
});

describe("catalogue API", () => {
  const get = (token: string, path: string) => request(app).get(path).set("Authorization", bearer(token));

  it("searches with filters from the URL", async () => {
    const { token } = await newUser({ city: "Bangalore", allergens: ["peanut"] });
    const res = await get(token, "/api/restaurants?max_price=300&min_spice=3&max_eta_minutes=30&veg_only=true&limit=2").expect(200);
    expect(res.body.city).toBe("Bengaluru");
    expect(res.body.restaurants.length).toBeGreaterThan(0);
    expect(res.body.restaurants.length).toBeLessThanOrEqual(2);
  });
  it("shows a menu, and answers clearly for an unknown restaurant or filter", async () => {
    const { token } = await newUser({ city: "Bengaluru" });
    const res = await get(token, "/api/restaurants/R001/menu").expect(200);
    expect(res.body.restaurant).toMatchObject({ id: "R001", delivers_to_you: true });
    expect((await get(token, "/api/restaurants/R999/menu").expect(404)).body.error.code).toBe("RESTAURANT_NOT_FOUND");
    await get(token, "/api/restaurants?max_prise=300").expect(400);
    await get(token, "/api/restaurants?max_price=cheap").expect(400);
  });
  it("needs a login and a city", async () => {
    await request(app).get("/api/restaurants").expect(401);
    const { token } = await newUser();
    expect((await get(token, "/api/restaurants").expect(409)).body.error.code).toBe("CITY_MISSING");
  });
  it("rejects a location far outside the chosen city", async () => {
    const { token } = await newUser({ city: "Pune" });
    await request(app).put("/api/profile").set("Authorization", bearer(token))
      .send({ diet: "veg", allergens: [], city: "Pune", location: { lat: 28.6, lng: 77.2 } }).expect(400);
  });
});
