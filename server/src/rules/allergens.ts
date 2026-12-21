/** The allergen labels used by the official dataset. */
const LABELLED = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;

// The dataset has no fish label ("Fish Fry" lists no allergens), so fish is found by dish name.
const FISH = "fish";
const CHECKABLE = new Set<string>([...LABELLED, FISH]);

/** Everyday words, mapped to dataset labels. Vague words map to every label they could mean. */
const SYNONYMS: Record<string, readonly string[]> = {
  dairy: ["milk", "lactose", "cheese", "paneer", "butter", "ghee", "curd", "cream", "yogurt", "yoghurt"],
  egg: ["anda"],
  gluten: ["wheat", "maida", "atta", "celiac", "coeliac"],
  peanut: ["groundnut", "moongphali", "mungfali"],
  shellfish: ["prawn", "shrimp", "crab", "lobster", "crustacean"],
  soy: ["soya", "soybean", "soyabean", "soy_bean", "soya_bean"],
  tree_nut: ["treenut", "cashew", "almond", "walnut", "pistachio", "hazelnut", "kaju", "badam"],
};
const VAGUE: Record<string, readonly string[]> = {
  nut: ["peanut", "tree_nut"],
  seafood: ["shellfish", FISH],
};

const LOOKUP = new Map<string, readonly string[]>([
  ...[...CHECKABLE].map((label) => [label, [label]] as const),
  ...Object.entries(SYNONYMS).flatMap(([label, words]) => words.map((word) => [word, [label]] as const)),
  ...Object.entries(VAGUE),
]);

/**
 * Turns user wording into dataset labels: "Groundnuts" becomes "peanut", "nuts" becomes both
 * nut labels. Unknown words are kept, because dropping an allergy silently would be dangerous.
 */
export function normaliseAllergens(input: readonly string[]): string[] {
  const labels = input.flatMap((raw) => {
    const word = raw.trim().toLowerCase().replace(/[\s-]+/g, "_").replace(/_(allergy|free)$/, "");
    if (word === "" || word === "none") return [];
    return LOOKUP.get(word) ?? LOOKUP.get(word.replace(/s$/, "")) ?? [word];
  });
  return [...new Set(labels)].sort();
}

/** Allergens we have no data for. No dish can be proven safe for them. */
export function uncheckableAllergens(allergens: readonly string[]): string[] {
  return allergens.filter((a) => !CHECKABLE.has(a));
}

export function allergensInDish(dish: { name: string; allergens: readonly string[] }): string[] {
  return /\bfish\b/i.test(dish.name) ? [...dish.allergens, FISH] : [...dish.allergens];
}
