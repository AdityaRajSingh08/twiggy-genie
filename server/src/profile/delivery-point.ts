import { AppError } from "../http/errors.js";
import { CITIES, cityCentre, findCity } from "../rules/delivery.js";
import type { ProfileInput } from "./profile.js";

/** Where to deliver: the shared location, or the city centre. */
export function deliveryPoint(profile: ProfileInput) {
  if (!profile.city) throw new AppError(409, "CITY_MISSING", "Add your city to your profile first.");
  const city = findCity(profile.city);
  if (!city) {
    throw new AppError(409, "CITY_NOT_SERVED", `Twiggy does not deliver in ${profile.city}. It serves ${CITIES.join(", ")}.`);
  }
  return { city, point: profile.location ?? cityCentre(city) };
}
