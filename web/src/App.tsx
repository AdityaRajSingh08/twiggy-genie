import { useCallback, useEffect, useState } from "react";
import { api, ApiError, messageOf, type Cart, type Profile } from "./api";
import { Auth } from "./Auth";
import { CartTicket } from "./CartTicket";
import { Chat } from "./Chat";
import { OrdersPage } from "./OrdersPage";
import { ProfilePage } from "./ProfilePage";

const PAGES = ["Chat", "Orders", "Profile"] as const;

export function App() {
  const [profile, setProfile] = useState<Profile | null>();
  const [cart, setCart] = useState<Cart | null>(null);
  const [page, setPage] = useState<(typeof PAGES)[number]>("Chat");
  /** Something to ask Genie as soon as the chat opens. */
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");
  const hasCart = Boolean(cart?.items.length);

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
      setPage("Chat");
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
          <img src="/icon.svg" alt="" width="34" height="34" /> Twiggy Genie
        </span>
        <nav>
          {PAGES.map((name) => (
            <button key={name} className="quiet" aria-current={page === name ? "page" : undefined} onClick={() => setPage(name)}>{name}</button>
          ))}
          <button className="quiet leave" onClick={logOut}>Log out</button>
        </nav>
      </header>
      {page === "Profile" && <ProfilePage profile={profile} onSaved={setProfile} />}
      {page === "Orders" && <OrdersPage onAsk={(text) => { setQuestion(text); setPage("Chat"); }} />}
      {page === "Chat" && (
        <div className={hasCart ? "columns with-cart" : "columns"}>
          <Chat profile={profile} onProfile={setProfile} question={question} onAsked={() => setQuestion("")} onCartChange={refreshCart} />
          {hasCart && <CartTicket cart={cart} />}
        </div>
      )}
    </div>
  );
}
