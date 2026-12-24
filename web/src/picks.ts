import type { Dish } from "./api";

const MOST = 4;

/** The dishes a reply offers, so they can be tapped. Only real tool results count, never the model's words alone. */
export function picksIn(reply: string, results: any[]): Dish[] {
  const text = reply.toLowerCase();
  const dishes: Dish[] = results.flatMap((r) => [
    ...(r?.restaurants ?? []).flatMap((place: any) => place.top_dishes.map((d: any) => ({ ...d, restaurant_name: place.name }))),
    ...(r?.alternatives ?? []),
    ...(r?.dishes ?? []).map((d: any) => ({ ...d, restaurant_name: r.restaurant.name })),
  ]);
  const named = dishes
    .filter((d) => text.includes(d.name.toLowerCase()) && new RegExp(`${d.price}(?!\\d)`).test(text))
    // The full name wins over a shorter one inside it, and the restaurant Genie named over the others.
    .sort((a, b) => b.name.length - a.name.length || Number(text.includes(b.restaurant_name.toLowerCase())) - Number(text.includes(a.restaurant_name.toLowerCase())));
  const picks: Dish[] = [];
  for (const dish of named) {
    const known = picks.some((p) => p.price === dish.price && p.name.toLowerCase().includes(dish.name.toLowerCase()));
    if (!known) picks.push(dish);
  }
  return picks.sort((a, b) => text.indexOf(a.name.toLowerCase()) - text.indexOf(b.name.toLowerCase())).slice(0, MOST);
}
