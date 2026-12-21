import type { Diet } from "../profile/profile.js";
import { allergensInDish, uncheckableAllergens } from "./allergens.js";

export interface DishFacts {
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
}
export interface EaterNeeds {
  diet: Diet;
  allergens: readonly string[];
}
export interface Conflict {
  code: "ALLERGEN_CONFLICT" | "ALLERGEN_UNKNOWN" | "DIET_CONFLICT";
  message: string;
}

const FITS_DIET: Record<Diet, (dish: DishFacts) => boolean> = {
  nonveg: () => true,
  eggetarian: (dish) => dish.veg_type !== "nonveg",
  veg: (dish) => dish.veg_type === "veg",
  jain: (dish) => dish.veg_type === "veg" && dish.jain_friendly,
};

/**
 * The one safety check for a dish, used by search, menus, carts and orders.
 * Returns why the user must not be given this dish, or null if it is safe.
 */
export function findConflict(dish: DishFacts, eater: EaterNeeds): Conflict | null {
  const unknown = uncheckableAllergens(eater.allergens);
  if (unknown.length) {
    return {
      code: "ALLERGEN_UNKNOWN",
      message: `Twiggy has no data about ${unknown.join(", ")}, so no dish can be confirmed safe.`,
    };
  }
  const present = allergensInDish(dish).filter((a) => eater.allergens.includes(a));
  if (present.length) {
    return { code: "ALLERGEN_CONFLICT", message: `${dish.name} contains ${present.join(", ")}.` };
  }
  if (!FITS_DIET[eater.diet](dish)) {
    return { code: "DIET_CONFLICT", message: `${dish.name} does not fit a ${eater.diet} diet.` };
  }
  return null;
}
