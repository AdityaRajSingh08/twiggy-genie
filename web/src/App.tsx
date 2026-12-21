import { useCallback, useEffect, useState } from "react";
import { api, ApiError, messageOf, type Cart, type Profile } from "./api";
import { Auth } from "./Auth";
import { CartTicket } from "./CartTicket";
import { Chat } from "./Chat";
import { ProfilePage } from "./ProfilePage";

export function App() {
  const [profile, setProfile] = useState<Profile | null>();
  const [cart, setCart] = useState<Cart | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setProfile(await api<Profile>("/profile"));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setProfile(null);
      else setError(messageOf(e));
    }
  }, []);
  const refreshCart = useCallback(() => {
    api<Cart>("/cart").then(setCart, () => setCart(null));
  }, []);

  useEffect(() => void load(), [load]);

  if (error) {
    return (
      <main className="notice">
        <p role="alert">{error}</p>
        <button onClick={() => location.reload()}>Try again</button>
      </main>
    );
  }
  if (profile === undefined) return <main className="notice">Loading…</main>;
  if (profile === null) return <Auth onDone={load} />;

  const logOut = async () => {
    try {
      await api("/auth/logout", "POST");
      setShowProfile(false);
      setCart(null);
      setProfile(null);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <div className="app">
      <header className="bar">
        <span className="brand">
          <img src="/icon.svg" alt="" width="28" height="28" /> Twiggy Genie
        </span>
        <nav>
          <button className="quiet" onClick={() => setShowProfile(!showProfile)}>
            {showProfile ? "Chat" : "Profile"}
          </button>
          <button className="quiet" onClick={logOut}>Log out</button>
        </nav>
      </header>
      {showProfile ? (
        <ProfilePage
          profile={profile}
          onSaved={(saved) => {
            setProfile(saved);
            setShowProfile(false);
          }}
        />
      ) : (
        <div className="columns">
          <Chat profile={profile} onCartChange={refreshCart} />
          <CartTicket cart={cart} />
        </div>
      )}
    </div>
  );
}
