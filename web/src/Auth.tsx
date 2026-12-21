import { useState, type FormEvent } from "react";
import { api, messageOf } from "./api";
import { emptyProfile, ProfileFields } from "./ProfileFields";

export function Auth({ onDone }: { onDone: () => Promise<void> }) {
  const [signingUp, setSigningUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [profile, setProfile] = useState(emptyProfile);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (signingUp) await api("/auth/signup", "POST", { email, password, profile });
      else await api("/auth/login", "POST", { email, password });
      await onDone();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <section className="pitch">
        <img src="/icon.svg" alt="" width="44" height="44" />
        <h1>Tell Genie what you feel like eating.</h1>
        <p className="sample">“Kuch teekha, 300 ke andar, 30 minute mein. Peanut mat dalna.”</p>
        <p>Your diet and allergies are checked on every dish, and nothing is ordered until you say yes.</p>
      </section>
      <form className="card" onSubmit={submit}>
        <h2>{signingUp ? "Create your account" : "Log in"}</h2>
        <label>
          Email
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete={signingUp ? "new-password" : "current-password"}
            required
            minLength={signingUp ? 10 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {signingUp && <small>At least 10 characters</small>}
        </label>
        {signingUp && <ProfileFields value={profile} onChange={setProfile} />}
        {error && <p role="alert" className="error">{error}</p>}
        <button disabled={busy}>{signingUp ? "Create account" : "Log in"}</button>
        <button
          type="button"
          className="link"
          onClick={() => {
            setSigningUp(!signingUp);
            setError("");
          }}
        >
          {signingUp ? "I already have an account" : "New here? Create an account"}
        </button>
      </form>
    </main>
  );
}
