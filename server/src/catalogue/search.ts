import { z } from "zod";
import type { Queryable } from "../db/pool.js";
import { AppError } from "../http/errors.js";
import { deliveryPoint } from "../profile/delivery-point.js";
import type { ProfileInput } from "../profile/profile.js";
import { normaliseAllergens } from "../rules/allergens.js";
import { etaMinutes, travelMinutes, type Point } from "../rules/delivery.js";
import { findConflict, type Conflict, type DishFacts, type EaterNeeds } from "../rules/dish-safety.js";
import { CUISINES } from "./load.js";

const flag = z.preprocess((v) => (v === "true" ? true : v === "false" ? false : v), z.boolean());

/** Filters on a dish. Numbers and booleans may arrive as text from a URL. */
const dishFilters = {
  dish: z.string().trim().min(1).max(80).optional().describe("Words in the dish name, such as 'paneer biryani'"),
  veg_only: flag.optional().describe("Only vegetarian dishes, even if the profile allows more"),
  exclude_allergens: z
    .preprocess((v) => (typeof v === "string" ? v.split(",") : v), z.array(z.string().max(50)).max(30))
    .optional()
    .describe("Allergens to avoid as well as those in the profile"),
  max_price: z.coerce.number().positive().optional().describe("Highest price of one dish, in rupees"),
  min_spice: z.coerce.number().int().min(0).max(5).optional().describe("0 is not spicy, 5 is very spicy. Use 3 for 'spicy'"),
  max_spice: z.coerce.number().int().min(0).max(5).optional(),
  max_eta_minutes: z.coerce.number().positive().optional().describe("Longest delivery time: cooking plus travel"),
};

export const searchInput = z.strictObject({
  ...dishFilters,
  restaurant: z.string().trim().min(1).max(80).optional().describe("Words in the restaurant name"),
  cuisine: z
    .preprocess((v) => CUISINES.find((c) => c.toLowerCase() === String(v).trim().toLowerCase()) ?? v, z.enum(CUISINES))
    .optional(),
  min_rating: z.coerce.number().min(0).max(5).optional().describe("Lowest restaurant rating"),
  include_closed: flag.default(false),
  limit: z.coerce.number().int().min(1).max(20).default(5),
});
export const menuInput = z.strictObject(dishFilters);
type DishFilters = z.output<typeof menuInput>;

interface RestaurantRow extends Point {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}
interface DishRow extends DishFacts {
  id: string;
  restaurant_id: string;
  spice_level: number;
  price: number;
  prep_minutes: number;
  rating: number;
}

// The description is left out on purpose: it is untrusted text that can carry instructions
// aimed at an AI. Clients get only facts, so there is nothing for an injection to travel in.
const RESTAURANT = "id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band";
const DISH = "id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating";

function eaterNeeds(profile: ProfileInput, filters: DishFilters): EaterNeeds {
  const extra = normaliseAllergens(filters.exclude_allergens ?? []);
  return { diet: profile.diet, allergens: [...new Set([...profile.allergens, ...extra])] };
}

/** True if every word is in the name. A plural matches its singular, as in "biryanis". */
function nameMatches(name: string, words: string | undefined): boolean {
  if (!words) return true;
  const text = name.toLowerCase();
  return words
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word) || (word.length > 3 && text.includes(word.replace(/s$/, ""))));
}

/** Splits the dishes that match the request into safe ones and a count of unsafe ones. */
function pickDishes(rows: DishRow[], filters: DishFilters, eater: EaterNeeds, travel: number | null) {
  const hidden: Partial<Record<Conflict["code"], number>> = {};
  const dishes = rows.flatMap((row) => {
    const { restaurant_id: _, ...dish } = row;
    const eta_minutes = travel === null ? null : etaMinutes([dish.prep_minutes], travel);
    const wanted =
      nameMatches(dish.name, filters.dish) &&
      (!filters.veg_only || dish.veg_type === "veg") &&
      dish.price <= (filters.max_price ?? Infinity) &&
      dish.spice_level >= (filters.min_spice ?? 0) &&
      dish.spice_level <= (filters.max_spice ?? 5) &&
      (eta_minutes ?? Infinity) <= (filters.max_eta_minutes ?? Infinity);
    if (!wanted) return [];
    const conflict = findConflict(dish, eater);
    if (conflict) {
      hidden[conflict.code] = (hidden[conflict.code] ?? 0) + 1;
      return [];
    }
    return [{ ...dish, eta_minutes }];
  });
  dishes.sort((a, b) => b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id));
  return { dishes, hidden };
}

const publicRestaurant = ({ lat: _lat, lng: _lng, ...facts }: RestaurantRow) => facts;

/** Restaurants in the user's city with at least one safe dish that meets every filter at once. */
export async function searchRestaurants(db: Queryable, profile: ProfileInput, input: z.output<typeof searchInput>) {
  const { city, point } = deliveryPoint(profile);
  const { rows: restaurants } = await db.query<RestaurantRow>(
    `SELECT ${RESTAURANT} FROM restaurants
     WHERE city = $1 AND ($2::text IS NULL OR cuisine = $2) AND rating >= $3::real AND (is_open OR $4)`,
    [city, input.cuisine ?? null, input.min_rating ?? 0, input.include_closed],
  );
  const named = restaurants.filter((r) => nameMatches(r.name, input.restaurant));
  const { rows: allDishes } = await db.query<DishRow>(
    `SELECT ${DISH} FROM dishes WHERE restaurant_id = ANY($1)`,
    [named.map((r) => r.id)],
  );
  const menus = Map.groupBy(allDishes, (dish) => dish.restaurant_id);

  const eater = eaterNeeds(profile, input);
  const hidden_dishes: Partial<Record<Conflict["code"], number>> = {};
  const matches = named.flatMap((row) => {
    const { dishes, hidden } = pickDishes(menus.get(row.id) ?? [], input, eater, travelMinutes(row, point));
    for (const [code, count] of Object.entries(hidden) as [Conflict["code"], number][]) {
      hidden_dishes[code] = (hidden_dishes[code] ?? 0) + count;
    }
    if (!dishes.length) return [];
    return [{ ...publicRestaurant(row), matching_dishes: dishes.length, top_dishes: dishes.slice(0, 3) }];
  });
  matches.sort((a, b) => Number(b.is_open) - Number(a.is_open) || b.rating - a.rating || a.id.localeCompare(b.id));
  // Lets an agent say "no Chinese food in Hyderabad" and offer what the city does have.
  const { rows: open } = await db.query<{ cuisine: string }>(
    "SELECT DISTINCT cuisine FROM restaurants WHERE city = $1 AND is_open ORDER BY cuisine",
    [city],
  );
  const { alternatives, note } = matches.length ? { alternatives: [], note: null } : await findAlternatives(db, profile, input);
  return {
    city,
    total_restaurants: matches.length,
    restaurants: matches.slice(0, input.limit),
    hidden_dishes,
    alternatives,
    note,
    cuisines_in_city: open.map((row) => row.cuisine),
  };
}

const MAX_ALTERNATIVES = 3;

/**
 * Real dishes to offer when nothing matches, so an assistant has no reason to invent any.
 * They ignore the dish, cuisine and restaurant asked for, but keep every other limit.
 */
async function findAlternatives(db: Queryable, profile: ProfileInput, input: z.output<typeof searchInput>) {
  const { city, point } = deliveryPoint(profile);
  const { rows: restaurants } = await db.query<RestaurantRow>(
    `SELECT ${RESTAURANT} FROM restaurants WHERE city = $1 AND is_open`,
    [city],
  );
  const { rows } = await db.query<DishRow>(`SELECT ${DISH} FROM dishes WHERE restaurant_id = ANY($1)`, [restaurants.map((r) => r.id)]);
  const menus = Map.groupBy(rows, (dish) => dish.restaurant_id);
  const { dish: asked, ...limits } = input;
  const eater = eaterNeeds(profile, input);
  const safeDishes = (filters: DishFilters) =>
    restaurants.flatMap((row) =>
      pickDishes(menus.get(row.id) ?? [], filters, eater, travelMinutes(row, point)).dishes.map((dish) => ({ dish, row })),
    );
  const found = safeDishes(limits).map(({ dish, row }) => ({
      ...dish,
      restaurant_id: row.id,
      restaurant_name: row.name,
      likeness: (asked?.split(/\s+/) ?? []).filter((word) => nameMatches(dish.name, word)).length + Number(row.cuisine === input.cuisine),
    }));
  found.sort((a, b) => b.likeness - a.likeness || b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id));
  // One size of each dish is enough: "Idli Sambar (Large)" and "Idli Sambar" are not two ideas.
  const kinds = Map.groupBy(found, (dish) => dish.name.replace(/ \(.*\)$/, ""));
  const alternatives = [...kinds.values()].slice(0, MAX_ALTERNATIVES).map(([best]) => {
    const { likeness: _, ...dish } = best!;
    return dish;
  });
  return { alternatives, note: explainEmpty() };

  /** Says exactly what ruled everything out, so "nothing under ₹150" is not reported as "nothing is open". */
  function explainEmpty(): string {
    if (alternatives.length) {
      const offers = alternatives.map((d) => `${d.name} from ${d.restaurant_name} for ₹${d.price}`);
      return `Nothing matched the request. Available instead, and safe for this user: ${offers.join("; ")}.`;
    }
    const { max_price, ...others } = limits;
    const cheapest = max_price === undefined ? undefined : safeDishes(others).map(({ dish }) => dish).sort((a, b) => a.price - b.price)[0];
    return cheapest
      ? `Restaurants are open in ${city}, but no dish of any cuisine that suits this user costs ₹${max_price} or less. The cheapest of all is ${cheapest.name}, for ₹${cheapest.price}, which may not be the kind of food they asked for. To see more, the user has to name a higher amount.`
      : `No dish in ${city} is safe for this user and meets all these limits at the moment.`;
  }
}

/** One restaurant's safe dishes. Unsafe ones are counted, never listed. */
export async function getMenu(db: Queryable, profile: ProfileInput, restaurantId: string, filters: DishFilters) {
  const { rows } = await db.query<RestaurantRow>(`SELECT ${RESTAURANT} FROM restaurants WHERE id = $1`, [restaurantId]);
  const restaurant = rows[0];
  if (!restaurant) throw new AppError(404, "RESTAURANT_NOT_FOUND", `There is no restaurant ${restaurantId}.`);
  const { rows: dishRows } = await db.query<DishRow>(`SELECT ${DISH} FROM dishes WHERE restaurant_id = $1`, [restaurantId]);

  const { city, point } = deliveryPoint(profile);
  const delivers_to_you = restaurant.city === city;
  const travel = delivers_to_you ? travelMinutes(restaurant, point) : null;
  const { dishes, hidden } = pickDishes(dishRows, filters, eaterNeeds(profile, filters), travel);
  return { restaurant: { ...publicRestaurant(restaurant), delivers_to_you }, dishes, hidden_dishes: hidden };
}
