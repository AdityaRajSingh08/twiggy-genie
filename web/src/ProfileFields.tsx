import { useState, type ReactNode } from "react";
import type { Diet, Profile } from "./api";

const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
export const DIETS: [diet: Diet, label: string, means: string, mark: string][] = [
  ["veg", "Vegetarian", "No meat, fish or egg", "veg"],
  ["jain", "Jain", "Veg, without root vegetables", "veg"],
  ["eggetarian", "Eggetarian", "Veg, and egg is fine", "egg"],
  ["nonveg", "Non-vegetarian", "Everything", "nonveg"],
];
export const ALLERGENS: [id: string, label: string, icon: string][] = [
  ["peanut", "Peanuts", "🥜"], ["tree_nut", "Tree nuts", "🌰"], ["dairy", "Dairy", "🥛"], ["gluten", "Gluten", "🌾"],
  ["egg", "Egg", "🥚"], ["soy", "Soy", "🫘"], ["shellfish", "Shellfish", "🦐"], ["fish", "Fish", "🐟"],
];
const BUDGETS = [200, 300, 500, 1000];

export const emptyProfile: Profile = {
  name: null, address: null, city: "Bengaluru", location: null, diet: "" as Diet, allergens: [], defaultBudget: 500,
};

export interface FieldsProps {
  value: Profile;
  onChange: (profile: Profile) => void;
}

export function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="card section">
      <header><h2>{title}</h2><p className="muted">{hint}</p></header>
      {children}
    </section>
  );
}

export function PlaceFields({ value, onChange }: FieldsProps) {
  const [note, setNote] = useState("");
  const set = (change: Partial<Profile>) => onChange({ ...value, ...change });
  const city = value.city ?? "";

  function shareLocation() {
    setNote("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        set({ location: { lat: coords.latitude, lng: coords.longitude } });
        setNote("");
      },
      () => setNote("Location was not shared, so delivery times use the city centre."),
    );
  }

  return (
    <div className="pair">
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
      <label className="wide">
        Delivery address
        <input autoComplete="street-address" placeholder="Flat, street, area" value={value.address ?? ""} onChange={(e) => set({ address: e.target.value || null })} />
      </label>
      <div className="wide location">
        <button type="button" className="quiet" onClick={shareLocation}>{value.location ? "Update my location" : "Use my location"}</button>
        <small>{note || (value.location ? "Exact location will be saved with your profile." : "Optional. Makes delivery times exact.")}</small>
      </div>
    </div>
  );
}

export function DietField({ value, onChange }: FieldsProps) {
  return (
    <fieldset className="tiles diets">
      <legend className="hidden">I eat</legend>
      {DIETS.map(([diet, label, means, mark]) => (
        <label key={diet} className="tile">
          <input type="radio" name="diet" required checked={value.diet === diet} onChange={() => onChange({ ...value, diet })} />
          <span><i className={`mark ${mark}`} /><b>{label}</b><small>{means}</small></span>
        </label>
      ))}
    </fieldset>
  );
}

export function AllergyField({ value, onChange }: FieldsProps) {
  const toggle = (id: string, on: boolean) =>
    onChange({ ...value, allergens: on ? [...value.allergens, id] : value.allergens.filter((a) => a !== id) });
  return (
    <fieldset className="tiles allergies">
      <legend className="hidden">I am allergic to</legend>
      {ALLERGENS.map(([id, label, icon]) => (
        <label key={id} className="tile never">
          <input type="checkbox" checked={value.allergens.includes(id)} onChange={(e) => toggle(id, e.target.checked)} />
          <span><i className="emoji" aria-hidden="true">{icon}</i><b>{label}</b></span>
        </label>
      ))}
    </fieldset>
  );
}

export function BudgetField({ value, onChange }: FieldsProps) {
  const set = (defaultBudget: number | null) => onChange({ ...value, defaultBudget });
  return (
    <div className="budget">
      <label className="rupees">
        <span className="hidden">Usual budget per order in rupees</span>
        <span aria-hidden="true">₹</span>
        <input type="number" min="1" inputMode="numeric" value={value.defaultBudget ?? ""} onChange={(e) => set(e.target.value ? Math.round(Number(e.target.value)) : null)} />
      </label>
      <div className="presets">
        {BUDGETS.map((amount) => (
          <button key={amount} type="button" className="quiet" aria-pressed={value.defaultBudget === amount} onClick={() => set(amount)}>₹{amount}</button>
        ))}
      </div>
    </div>
  );
}
