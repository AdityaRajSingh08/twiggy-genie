import { useState, type FormEvent } from "react";
import { api, messageOf } from "./api";
import { Genie } from "./Genie";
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
        <Genie mood="speaking" />
        <h1>Bhook lagi? Bas bol do.</h1>
        <div className="demo">
          <p className="message user">Kuch teekha, 300 ke andar. Peanut mat dalna.</p>
          <p className="message genie">Kadai Paneer, ₹272, 25 minute mein. Mangwa doon?</p>
        </div>
        <p>Talk or type, in English, Hindi or a mix. Genie remembers your diet and allergies, and never orders until you say yes.</p>
      </section>
      <form className="card" onSubmit={submit}>
        <h2>{signingUp ? "Let’s get to know you" : "Good to see you again"}</h2>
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
