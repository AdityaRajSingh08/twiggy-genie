export interface Point {
  lat: number;
  lng: number;
}

/** The six cities Twiggy serves. A centre is the fallback when a user shares no exact location. */
const CENTRES = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
} as const satisfies Record<string, Point>;
export type City = keyof typeof CENTRES;
export const CITIES = Object.keys(CENTRES) as City[];

const CITY_ALIASES: Record<string, City> = {
  bangalore: "Bengaluru",
  bombay: "Mumbai",
  "new delhi": "Delhi",
  madras: "Chennai",
  poona: "Pune",
};

export function findCity(text: string): City | null {
  const name = text.trim().toLowerCase();
  return CITIES.find((city) => city.toLowerCase() === name) ?? CITY_ALIASES[name] ?? null;
}

export const cityCentre = (city: City): Point => CENTRES[city];

/** Straight-line distance in kilometres (haversine formula). */
export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Assumed average scooter speed in city traffic. The brief does not give one.
const SPEED_KMPH = 25;

export function travelMinutes(from: Point, to: Point): number {
  return Math.ceil((distanceKm(from, to) / SPEED_KMPH) * 60);
}

/** Dishes cook at the same time, so an order waits for its slowest dish and then travels. */
export function etaMinutes(prepMinutes: readonly number[], travel: number): number {
  return Math.max(...prepMinutes) + travel;
}
