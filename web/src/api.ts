export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export interface Profile {
  name: string | null;
  address: string | null;
  city: string | null;
  location: { lat: number; lng: number } | null;
  diet: Diet;
  allergens: string[];
  defaultBudget: number | null;
}
export interface Cart {
  restaurant: { id: string; name: string } | null;
  items: { dish_id: string; name: string; quantity: number; line_total: number; veg_type: "veg" | "egg" | "nonveg" }[];
  total: number;
  eta_minutes: number | null;
  default_budget: number | null;
  problems: { message: string }[];
}
/** A dish as the search and menu tools return it. */
export interface Dish {
  id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  spice_level: number;
  price: number;
  eta_minutes: number | null;
  restaurant_name: string;
}
export interface Order {
  order_id: string;
  restaurant: { name: string };
  items: { dish_id: string; name: string; quantity: number }[];
  placed_at: string;
  total: number;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  minutes_left: number;
  can_cancel: boolean;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Calls the Twiggy API. The login cookie is sent by the browser. */
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.message ?? "Twiggy could not be reached. Please try again.");
  return data as T;
}

export function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return "Something went wrong. Please try again.";
  try {
    return JSON.parse(error.message).error.message; // Chat errors carry the API's JSON as text.
  } catch {
    return error.message;
  }
}
