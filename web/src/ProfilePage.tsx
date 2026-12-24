import { useState, type FormEvent } from "react";
import { api, messageOf, type Profile } from "./api";
import { Genie } from "./Genie";
import { ALLERGENS, AllergyField, BudgetField, DietField, DIETS, PlaceFields, Section } from "./ProfileFields";

export function ProfilePage({ profile, onSaved }: { profile: Profile; onSaved: (profile: Profile) => void }) {
  const [draft, setDraft] = useState(profile);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const changed = JSON.stringify(draft) !== JSON.stringify(profile);
  const change = (next: Profile) => {
    setSaved(false);
    setDraft(next);
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      const stored = await api<Profile>("/profile", "PUT", draft);
      setDraft(stored);
      setError("");
      setSaved(true);
      onSaved(stored);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const fields = { value: draft, onChange: change };
  return (
    <main className="page profile">
      <Passport profile={draft} />
      <form className="sections" onSubmit={save}>
        <Section title="What you eat" hint="Genie only shows dishes that fit."><DietField {...fields} /></Section>
        <Section title="Never serve me" hint="Tap your allergies. Dishes with these stay hidden, always."><AllergyField {...fields} /></Section>
        <Section title="Usual budget" hint="Above this, Genie asks you twice before ordering."><BudgetField {...fields} /></Section>
        <Section title="You and your address" hint="Restaurants and times depend on your city."><PlaceFields {...fields} /></Section>
        <ConnectAssistant />
        {(changed || saved || error) && (
          <div className="savebar">
            <p role="status" className={error ? "error" : ""}>{error || (changed ? "You have unsaved changes" : "Saved. Genie will remember.")}</p>
            {changed && <button type="button" className="quiet" onClick={() => change(profile)}>Undo</button>}
            {changed && <button>Save changes</button>}
          </div>
        )}
      </form>
    </main>
  );
}

/** What the choices mean in one glance. It follows the form while you edit. */
function Passport({ profile }: { profile: Profile }) {
  const diet = DIETS.find(([id]) => id === profile.diet);
  const never = ALLERGENS.filter(([id]) => profile.allergens.includes(id));
  return (
    <aside className="passport" aria-label="Your food passport">
      <Genie />
      <h1>{profile.name ? `${profile.name}’s food passport` : "Your food passport"}</h1>
      <dl>
        <div><dt>Eats</dt><dd>{diet && <i className={`mark ${diet[3]}`} />}{diet?.[1] ?? "Not chosen"}</dd></div>
        <div><dt>Never</dt><dd>{never.length ? never.map(([, label, icon]) => `${icon} ${label}`).join(", ") : "No allergies"}</dd></div>
        <div><dt>Budget</dt><dd>{profile.defaultBudget ? `₹${profile.defaultBudget} per order` : "No limit"}</dd></div>
        <div><dt>City</dt><dd>{profile.city ?? "Not set"}</dd></div>
      </dl>
    </aside>
  );
}

function ConnectAssistant() {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");

  async function create() {
    try {
      setToken((await api<{ token: string }>("/mcp-token", "POST")).token);
      setError("");
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <details className="card developer">
      <summary><b>Order from another assistant</b><small>For Claude, Cursor or any MCP client</small></summary>
      <p>Your diet, allergy and budget rules apply there too.</p>
      <p>Server address: <code>{location.origin}/mcp</code></p>
      {token ? (
        <>
          <p>Send this as a bearer token. It is shown only once and lasts 30 days.</p>
          <code className="token">{token}</code>
        </>
      ) : (
        <p className="location">
          <button type="button" className="quiet" onClick={create}>Create access token</button>
          <small>Creating a new token cancels your previous one.</small>
        </p>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </details>
  );
}
