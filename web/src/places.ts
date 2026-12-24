export interface Point { lat: number; lng: number }

/** The cities that have restaurants. The same centres as the server's rules/delivery.ts. */
const SERVED: Record<string, Point> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 }, Mumbai: { lat: 19.076, lng: 72.8777 }, Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 }, Chennai: { lat: 13.0827, lng: 80.2707 }, Pune: { lat: 18.5204, lng: 73.8567 },
};
/** The server refuses an exact location farther than this from the chosen city. */
const SERVED_WITHIN_KM = 40;

/** Only used to name where the user is. Kept here so that the location is not sent to a maps service. */
const PLACES: [name: string, lat: number, lng: number][] = [
  ["Ludhiana, Punjab", 30.901, 75.857], ["Amritsar, Punjab", 31.634, 74.872], ["Jalandhar, Punjab", 31.326, 75.576],
  ["Patiala, Punjab", 30.34, 76.387], ["Bathinda, Punjab", 30.211, 74.945], ["Mohali, Punjab", 30.705, 76.718],
  ["Phagwara, Punjab", 31.224, 75.771], ["Hoshiarpur, Punjab", 31.532, 75.917], ["Pathankot, Punjab", 32.274, 75.652],
  ["Moga, Punjab", 30.817, 75.171], ["Firozpur, Punjab", 30.933, 74.622], ["Sangrur, Punjab", 30.246, 75.842],
  ["Chandigarh", 30.734, 76.779], ["Ambala, Haryana", 30.378, 76.777], ["Hisar, Haryana", 29.149, 75.722], ["Karnal, Haryana", 29.686, 76.99],
  ["Shimla, Himachal Pradesh", 31.105, 77.173], ["Jammu", 32.727, 74.857], ["Srinagar", 34.084, 74.797], ["Dehradun, Uttarakhand", 30.317, 78.032],
  ["Jaipur, Rajasthan", 26.912, 75.787], ["Jodhpur, Rajasthan", 26.239, 73.024], ["Udaipur, Rajasthan", 24.585, 73.712], ["Kota, Rajasthan", 25.214, 75.865],
  ["Agra, Uttar Pradesh", 27.177, 78.008], ["Lucknow, Uttar Pradesh", 26.847, 80.946], ["Kanpur, Uttar Pradesh", 26.45, 80.332],
  ["Varanasi, Uttar Pradesh", 25.318, 82.974], ["Prayagraj, Uttar Pradesh", 25.436, 81.846], ["Meerut, Uttar Pradesh", 28.984, 77.706],
  ["Patna, Bihar", 25.594, 85.138], ["Ranchi, Jharkhand", 23.344, 85.31], ["Jamshedpur, Jharkhand", 22.805, 86.203], ["Kolkata, West Bengal", 22.573, 88.364],
  ["Guwahati, Assam", 26.145, 91.736], ["Bhubaneswar, Odisha", 20.296, 85.825], ["Raipur, Chhattisgarh", 21.251, 81.63],
  ["Bhopal, Madhya Pradesh", 23.26, 77.413], ["Indore, Madhya Pradesh", 22.72, 75.858], ["Gwalior, Madhya Pradesh", 26.218, 78.183],
  ["Ahmedabad, Gujarat", 23.023, 72.571], ["Surat, Gujarat", 21.17, 72.831], ["Vadodara, Gujarat", 22.307, 73.181], ["Rajkot, Gujarat", 22.304, 70.802],
  ["Nagpur, Maharashtra", 21.146, 79.088], ["Nashik, Maharashtra", 19.998, 73.79], ["Panaji, Goa", 15.491, 73.828],
  ["Visakhapatnam, Andhra Pradesh", 17.687, 83.218], ["Vijayawada, Andhra Pradesh", 16.506, 80.648], ["Mysuru, Karnataka", 12.296, 76.639], ["Mangaluru, Karnataka", 12.914, 74.856],
  ["Coimbatore, Tamil Nadu", 11.017, 76.956], ["Madurai, Tamil Nadu", 9.925, 78.12], ["Kochi, Kerala", 9.931, 76.267], ["Thiruvananthapuram, Kerala", 8.524, 76.936],
];
const NAMED_WITHIN_KM = 60;

/** Straight-line distance in kilometres (haversine formula). */
function km(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export interface Found {
  city: string;
  /** Null if Twiggy has no restaurants where the user is. Times then start from the city centre. */
  location: Point | null;
  note: string;
}

/** Turns coordinates into a city with restaurants, and says plainly if the user is somewhere else. */
export function locate(here: Point): Found {
  const [closest] = Object.entries(SERVED).map(([city, centre]) => ({ city, away: km(here, centre) })).sort((a, b) => a.away - b.away);
  const { city, away } = closest!;
  if (away <= SERVED_WITHIN_KM) return { city, location: here, note: `Found you in ${city}. Delivery times are now exact.` };
  const [place] = PLACES.map(([name, lat, lng]) => ({ name, away: km(here, { lat, lng }) })).sort((a, b) => a.away - b.away);
  const where = place!.away <= NAMED_WITHIN_KM ? `near ${place!.name}` : "outside our cities";
  return { city, location: null, note: `You're ${where}. Twiggy has no restaurants there yet, so I picked ${city}, the closest city we serve (${Math.round(away)} km).` };
}

/** Asks the browser where the user is. Call it only after a click, so the permission question makes sense. */
export async function findMe(): Promise<Found> {
  if (!navigator.geolocation) throw new Error("This browser can't share a location. Please choose your city.");
  const ask = (options: PositionOptions) => new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));
  try {
    const { coords } = await ask({ enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
    return locate({ lat: coords.latitude, lng: coords.longitude });
  } catch (error) {
    const blocked = (error as GeolocationPositionError).code === 1;
    throw new Error(blocked ? "Location is blocked. Allow it in the browser's address bar, or choose your city." : "I couldn't find your location. Please choose your city.");
  }
}
