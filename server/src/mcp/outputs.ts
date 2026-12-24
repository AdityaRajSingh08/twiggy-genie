import { z } from "zod";
import { DIETS } from "../profile/profile.js";
import { STATUSES } from "../orders/lifecycle.js";

// Output schemas for the MCP tools. Results are parsed through these before they are sent, so
// only the fields listed here can ever reach an assistant.

const rupees = z.number().int().describe("Whole rupees");
const spice = z.number().int().describe("0 is not spicy, 5 is very spicy");
const vegType = z.enum(["veg", "egg", "nonveg"]);
const hiddenDishes = z
  .object({
    ALLERGEN_CONFLICT: z.number().int().optional(),
    ALLERGEN_UNKNOWN: z.number().int().optional(),
    DIET_CONFLICT: z.number().int().optional(),
  })
  .describe("How many dishes matched the request but were hidden as unsafe for this user, by reason");

const dish = z.object({
  id: z.string(),
  name: z.string(),
  veg_type: vegType,
  jain_friendly: z.boolean(),
  spice_level: spice,
  allergens: z.array(z.string()),
  price: rupees,
  prep_minutes: z.number().int(),
  rating: z.number(),
  eta_minutes: z.number().int().nullable().describe("Cooking plus travel to this user"),
});
const restaurant = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean().describe("Only open restaurants take orders"),
  price_band: z.number().int().describe("1 is cheapest, 4 is most expensive"),
});

export const searchOutput = z.object({
  city: z.string(),
  applied_profile: z.object({
    diet: z.enum(DIETS),
    allergens: z.array(z.string()),
    default_budget: rupees.nullable(),
  }),
  total_restaurants: z.number().int(),
  restaurants: z.array(
    restaurant.extend({ matching_dishes: z.number().int(), top_dishes: z.array(dish).describe("Up to 3 best-rated matches") }),
  ),
  hidden_dishes: hiddenDishes,
  alternatives: z
    .array(dish.extend({ restaurant_id: z.string(), restaurant_name: z.string() }))
    .describe("Filled only when nothing matches: other safe dishes to suggest. They are not what was asked for, so say that"),
  note: z.string().nullable().describe("Filled only when nothing matches: what ruled everything out"),
  cuisines_in_city: z.array(z.string()).describe("Cuisines with an open restaurant in this city"),
});

export const menuOutput = z.object({
  restaurant: restaurant.extend({ delivers_to_you: z.boolean() }),
  dishes: z.array(dish),
  hidden_dishes: hiddenDishes,
});

export const cartOutput = z.object({
  restaurant: z.object({ id: z.string(), name: z.string(), cuisine: z.string(), is_open: z.boolean() }).nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number().int(),
      unit_price: rupees,
      line_total: rupees,
      veg_type: vegType,
      spice_level: spice,
      allergens: z.array(z.string()),
    }),
  ),
  total: rupees,
  eta_minutes: z.number().int().nullable(),
  default_budget: rupees.nullable(),
  remaining_budget: z.number().int().nullable().describe("Negative if the cart is over the usual budget"),
  exclude_allergens: z.array(z.string()),
  problems: z
    .array(z.object({ code: z.string(), message: z.string(), dish_id: z.string() }))
    .describe("Reasons the cart cannot be ordered now. Empty means it is fine"),
});

export const previewOutput = z.object({
  confirmation_id: z.string().describe("Pass to place_order only after the user says yes to this preview"),
  expires_at: z.string(),
  cart: cartOutput,
  deliver_to: z.string(),
  needs_second_confirmation: z.boolean().describe("True if the user will have to be asked a second time"),
  warnings: z.array(z.string()).describe("Show these to the user"),
});

export const orderOutput = z.object({
  order_id: z.string(),
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), unit_price: rupees, quantity: z.number().int() })),
  total: rupees,
  deliver_to: z.string(),
  placed_at: z.string(),
  status: z.enum([...STATUSES, "CANCELLED"]),
  history: z.array(z.object({ status: z.string(), at: z.string() })),
  minutes_left: z.number().int(),
  can_cancel: z.boolean(),
});

export const placeOutput = z.object({
  status: z.enum(["placed", "needs_second_confirmation"]).describe("Only 'placed' means food was ordered"),
  order: orderOutput.optional(),
  message: z.string().optional(),
  confirmation_id: z.string().optional().describe("A new id, for use after the user says yes again"),
  expires_at: z.string().optional(),
});
