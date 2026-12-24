import { useState } from "react";
import type { Diet, Profile } from "./api";

const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const DIETS: [Diet, string][] = [
  ["veg", "Vegetarian"], ["jain", "Jain"], ["eggetarian", "Eggetarian"], ["nonveg", "Non-vegetarian"],
];
const ALLERGENS: [string, string][] = [
  ["peanut", "Peanuts"], ["tree_nut", "Tree nuts"], ["dairy", "Dairy"], ["gluten", "Gluten"],
  ["egg", "Egg"], ["soy", "Soy"], ["shellfish", "Shellfish"], ["fish", "Fish"],
];

export const emptyProfile: Profile = {
  name: null, address: null, city: "Bengaluru", location: null, diet: "" as Diet, allergens: [], defaultBudget: 500,
};

interface Props {
  value: Profile;
  onChange: (profile: Profile) => void;
}

export function ProfileFields({ value, onChange }: Props) {
  const [locationNote, setLocationNote] = useState("");
  const set = (change: Partial<Profile>) => onChange({ ...value, ...change });
  const city = value.city ?? "";

  function shareLocation() {
    setLocationNote("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        set({ location: { lat: coords.latitude, lng: coords.longitude } });
        setLocationNote("");
      },
      () => setLocationNote("Location was not shared, so delivery times use the city centre."),
    );
  }

  return (
    <>
      <label>
        Name
        <input autoComplete="given-name" value={value.name ?? ""} onChange={(e) => set({ name: e.target.value || null })} />
      </label>
      <label>
        City
        <select value={city} onChange={(e) => set({ city: e.target.value, location: null })}>
          {!CITIES.includes(city) && <option value={city}>{city || "Choose a city"}</option>}
          {CITIES.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <label>
        Delivery address
        <input autoComplete="street-address" value={value.address ?? ""} onChange={(e) => set({ address: e.target.value || null })} />
      </label>
      <div className="location">
        <button type="button" className="quiet" onClick={shareLocation}>
          {value.location ? "Update my location" : "Use my location for exact times"}
        </button>
        <small>{locationNote || (value.location ? "Exact location will be saved with your profile." : "Optional")}</small>
      </div>
      <fieldset>
        <legend>I eat</legend>
        <div className="chips">
          {DIETS.map(([diet, label]) => (
            <label key={diet} className="chip">
              <input type="radio" name="diet" required checked={value.diet === diet} onChange={() => set({ diet })} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>I am allergic to</legend>
        <div className="chips">
          {ALLERGENS.map(([id, label]) => (
            <label key={id} className="chip">
              <input
                type="checkbox"
                checked={value.allergens.includes(id)}
                onChange={(e) =>
                  set({ allergens: e.target.checked ? [...value.allergens, id] : value.allergens.filter((a) => a !== id) })
                }
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        Usual budget per order (₹)
        <input
          type="number"
          min="1"
          inputMode="numeric"
          value={value.defaultBudget ?? ""}
          onChange={(e) => set({ defaultBudget: e.target.value ? Math.round(Number(e.target.value)) : null })}
        />
      </label>
    </>
  );
}
