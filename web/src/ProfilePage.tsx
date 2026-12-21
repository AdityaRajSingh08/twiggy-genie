import { useState, type FormEvent } from "react";
import { api, messageOf, type Profile } from "./api";
import { ProfileFields } from "./ProfileFields";

export function ProfilePage({ profile, onSaved }: { profile: Profile; onSaved: (profile: Profile) => void }) {
  const [draft, setDraft] = useState(profile);
  const [error, setError] = useState("");

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      onSaved(await api<Profile>("/profile", "PUT", draft));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <main className="profile">
      <form className="card" onSubmit={save}>
        <h2>Your profile</h2>
        <ProfileFields value={draft} onChange={setDraft} />
        {error && <p role="alert" className="error">{error}</p>}
        <button>Save profile</button>
      </form>
      <ConnectAssistant />
    </main>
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
    <section className="card">
      <h2>Order from another assistant</h2>
      <p>Connect Claude, Cursor or any MCP client to Twiggy. The same diet, allergy and budget checks apply there.</p>
      <p>Server address: <code>{location.origin}/mcp</code></p>
      {token ? (
        <>
          <p>Send this as a bearer token. It is shown only once and lasts 30 days.</p>
          <code className="token">{token}</code>
        </>
      ) : (
        <>
          <button type="button" onClick={create}>Create access token</button>
          <small>Creating a new token cancels your previous one.</small>
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
