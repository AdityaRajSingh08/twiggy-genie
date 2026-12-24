import { useEffect, useState } from "react";
import { FoodArt } from "./FoodArt";
import { Genie } from "./Genie";

/** An example chat. The dish, restaurant, price and time come from the real menu. */
const EXAMPLE: { from: "user" | "genie"; text: string }[] = [
  { from: "user", text: "Kuch teekha, 300 ke andar. Peanut mat dalna." },
  { from: "genie", text: "Arre, mast mood! Tadka Cafe 73 ka Kadai Paneer, ₹272, 25 minute mein. Mangwa doon?" },
  { from: "user", text: "Haan, mangwa do!" },
  { from: "genie", text: "Done! Nikal raha hai kitchen se." },
];
const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const CUISINES = ["Biryani", "Chinese", "Desserts", "Healthy", "North Indian", "Seafood", "South Indian", "Street Food"];

interface Props {
  /** Null for a logged-in user, who goes back to the chat instead. */
  onLogIn: (() => void) | null;
  onStart: () => void;
}

export function Welcome({ onLogIn, onStart }: Props) {
  const start = onLogIn ? "Start ordering" : "Back to Genie";
  return (
    <div className="landing">
      <header className="bar">
        <span className="brand"><img src="/icon.svg" alt="" width="34" height="34" /> Twiggy Genie</span>
        <nav>
          {onLogIn && <button className="quiet" onClick={onLogIn}>Log in</button>}
          <button className="start" onClick={onStart}>{start}</button>
        </nav>
      </header>
      <main>
        <section className="hero">
          <div className="hero-words">
            <h1>Bhook lagi? Bas bol do.</h1>
            <p>Genie is your foodie friend. Tell him what you feel like, out loud or in text, in English, Hindi or a mix. He finds it, checks it is safe for you, and orders when you say yes.</p>
            <button className="big" onClick={onStart}>{start}</button>
          </div>
          <Example />
        </section>

        <section className="strip" aria-label="What is on the menu">
          <p><b>120</b> restaurants, <b>3,000</b> dishes, <b>6</b> cities</p>
          <ul className="cuisines">{CUISINES.map((name) => <li key={name}><FoodArt name={name} />{name}</li>)}</ul>
          <p className="muted">{CITIES.join(", ")}</p>
        </section>

        <section className="story">
          <div>
            <h2>Talk the way you talk</h2>
            <p>No menus to dig through. Say it half in Hindi, stop to think, change your mind. Genie waits until you finish.</p>
          </div>
          <div className="phrases">
            <p className="message user">Something light for lunch, under 250</p>
            <p className="message user">Yaar, kuch meetha khana hai</p>
            <p className="message user">३०० रुपये के अंदर कुछ तीखा</p>
          </div>
        </section>

        <section className="story flip">
          <div>
            <h2>Allergic to egg? You won’t even see it</h2>
            <p>Your diet and allergies are checked on every dish, every time. Genie can’t skip the check, even if you ask him nicely.</p>
          </div>
          <div className="safety" role="img" aria-label="Lemon Rice and Masala Dosa are offered. Egg Fried Rice is hidden.">
            <span><FoodArt name="Lemon Rice" />Lemon Rice</span>
            <span className="no"><FoodArt name="Egg Fried Rice" />Egg Fried Rice</span>
            <span><FoodArt name="Masala Dosa" />Masala Dosa</span>
          </div>
        </section>

        <section className="story">
          <div>
            <h2>Nothing is ordered without your yes</h2>
            <p>You see the dish, the total and the time first. Go over your usual budget and Genie asks twice. If you are talking, the final yes is always a tap.</p>
          </div>
          <div className="bill" aria-hidden="true">
            <p><span>1 × Kadai Paneer</span><b className="amount">₹272</b></p>
            <div className="answer"><span className="pill">Yes, place the order</span><span className="pill quiet">Not yet</span></div>
          </div>
        </section>

        <section className="finish">
          <Genie mood="speaking" />
          <h2>Toh, kya khaoge?</h2>
          <button className="big" onClick={onStart}>{start}</button>
          <p>Use Claude or another AI assistant? Connect it to Twiggy from your profile, and the same safety checks apply.</p>
          <small>Twiggy is a demo project. Orders are pretend: nothing is charged or delivered.</small>
        </section>
      </main>
    </div>
  );
}

/** Plays the example one message at a time, then starts over. Everything shows at once if the user prefers less motion. */
function Example() {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [shown, setShown] = useState(still ? EXAMPLE.length : 1);
  useEffect(() => {
    if (still) return;
    const done = shown === EXAMPLE.length;
    const timer = setTimeout(() => setShown(done ? 1 : shown + 1), done ? 6000 : 1900);
    return () => clearTimeout(timer);
  }, [shown, still]);
  const talking = EXAMPLE[shown - 1]!.from === "genie";
  return (
    <div className="example">
      <Genie mood={talking ? "speaking" : "listening"} />
      <div className="example-chat" aria-label="An example chat">
        {EXAMPLE.map(({ from, text }, i) => <p key={text} className={`message ${from}`} data-shown={i < shown}>{text}</p>)}
      </div>
    </div>
  );
}
