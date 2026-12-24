import { useState, type FormEvent } from "react";
import { api, messageOf } from "./api";
import { Genie } from "./Genie";
import { AllergyField, BudgetField, DietField, emptyProfile, PlaceFields } from "./ProfileFields";

interface Props {
  startWith: "login" | "signup";
  onBack: () => void;
  onDone: () => Promise<void>;
}

export function Auth({ startWith, onBack, onDone }: Props) {
  const [signingUp, setSigningUp] = useState(startWith === "signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [profile, setProfile] = useState(emptyProfile);
  const [error, setError] = useState("");
  /** Signing up has two steps: the account, then the food. */
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (signingUp && step === 1) return setStep(2);
    setBusy(true);
    try {
      if (signingUp) await api("/auth/signup", "POST", { email, password, profile });
      else await api("/auth/login", "POST", { email, password });
      await onDone();
    } catch (e) {
      setError(messageOf(e));
      setStep(1); // Every refusal here is about the email or password.
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <section className="pitch">
        <button type="button" className="link back" onClick={onBack}>← What is Genie?</button>
        <Genie mood="speaking" />
        <h1>Bhook lagi? Bas bol do.</h1>
        <div className="demo">
          <p className="message user">Kuch teekha, 300 ke andar. Peanut mat dalna.</p>
          <p className="message genie">Kadai Paneer, ₹272, 25 minute mein. Mangwa doon?</p>
        </div>
        <p>Talk or type, in English, Hindi or a mix. Genie remembers your diet and allergies, and never orders until you say yes.</p>
      </section>
      <form className="card" onSubmit={submit}>
        {signingUp && <p className="steps">Step {step} of 2</p>}
        <h2>{!signingUp ? "Good to see you again" : step === 1 ? "Let’s get you in" : "Now the important part: food"}</h2>
        {step === 1 && <>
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
        {signingUp && <PlaceFields value={profile} onChange={setProfile} />}
        </>}
        {signingUp && step === 2 && (
          <>
            <h3>What do you eat?</h3>
            <DietField value={profile} onChange={setProfile} />
            <h3>Any allergies?</h3>
            <AllergyField value={profile} onChange={setProfile} />
            <h3>Usual budget per order</h3>
            <BudgetField value={profile} onChange={setProfile} />
          </>
        )}
        {error && <p role="alert" className="error">{error}</p>}
        <button disabled={busy}>{!signingUp ? "Log in" : step === 1 ? "Next" : "Create account"}</button>
        {signingUp && step === 2 && <button type="button" className="quiet" onClick={() => setStep(1)}>Back</button>}
        <button
          type="button"
          className="link"
          onClick={() => {
            setSigningUp(!signingUp);
            setStep(1);
            setError("");
          }}
        >
          {signingUp ? "I already have an account" : "New here? Create an account"}
        </button>
      </form>
    </main>
  );
}
