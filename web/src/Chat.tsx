import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, messageOf, type Cart, type Profile } from "./api";
import { OrderCard } from "./OrderCard";
import { RichText } from "./RichText";
import { FoodArt } from "./FoodArt";
import { Genie, type Mood } from "./Genie";
import { FLIGHT_MS, Lamp } from "./Lamp";
import { findMe } from "./places";
import { picksIn } from "./picks";
import { saidSoFar } from "./speakable";
import { resultOf, ToolTraces } from "./ToolTrace";
import { canListen, chime, greet, GREETING, listen, problemOf, speak, stopSpeaking, type Listening, type Recording } from "./voice";
import { canWake, waitForWakeWord } from "./wake";
import { afterWakeWord } from "./wake-word";

/** Greetings and ideas for the time of day, so the first screen already fits the moment. */
const MOMENTS: { until: number; hello: string; ideas: string[] }[] = [
  { until: 5, hello: "Late night craving", ideas: ["Midnight snack under ₹200", "Kuch meetha chahiye", "Something quick, within 25 minutes"] },
  { until: 11, hello: "Good morning", ideas: ["A light breakfast under ₹150", "Dosa ya idli, jaldi se", "Something filling but not spicy"] },
  { until: 16, hello: "Lunch time", ideas: ["Kuch halka lunch, 250 ke andar", "Something spicy under ₹300", "Lunch for two"] },
  { until: 19, hello: "Snack time", ideas: ["Shaam ka snack, 150 ke andar", "Something crispy and spicy", "I'm looking for desserts"] },
  { until: 24, hello: "Dinner time", ideas: ["Something spicy under ₹300, within 30 minutes", "Kuch halka dinner, 250 ke andar", "Dinner for two"] },
];
const momentNow = () => MOMENTS.find((m) => new Date().getHours() < m.until)!;

interface Usual { times_ordered: number; restaurant: { name: string }; items: { name: string; quantity: number }[]; problems: unknown[] }

/** The lamp scene lasts at least this long, so that it is not cut off when a request follows in the same breath. */
const LAMP_MS = 2_400;
/** Genie is out of the lamp after this long, and can speak. */
const RISEN_MS = 1_100;
/** Genie sleeps in his lamp each time the site is opened, until he is woken. */
let wokenBefore = false;

const textOf = (message?: UIMessage) => message?.parts.map((p) => (p.type === "text" ? p.text : "")).join("") ?? "";

// Only the new message is sent. The server keeps the conversation.
const transport = new DefaultChatTransport({
  api: "/api/chat",
  prepareSendMessagesRequest: ({ messages, body }) => ({ body: { text: textOf(messages.at(-1)), spoken: body?.spoken === true } }),
});

interface Props {
  profile: Profile;
  onProfile: (profile: Profile) => void;
  question: string;
  onAsked: () => void;
  onCartChange: () => void;
}

export function Chat(props: Props) {
  const [history, setHistory] = useState<UIMessage[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api<UIMessage[]>("/chat").then(setHistory, (e) => setError(messageOf(e)));
  }, []);
  if (error) return <main className="chat"><p role="alert" className="error">{error}</p></main>;
  if (!history) return <main className="chat" aria-busy="true" />;
  return <Conversation {...props} history={history} />;
}

function Conversation({ history, profile, onProfile, question, onAsked, onCartChange }: Props & { history: UIMessage[] }) {
  const { messages, sendMessage, regenerate, setMessages, status, error, clearError } = useChat({ messages: history, transport });
  const [draft, setDraft] = useState("");
  const [resetError, setResetError] = useState("");
  const [usual, setUsual] = useState<Usual | null>(null);
  const end = useRef<HTMLDivElement>(null);
  /** How much of a spoken reply has been said. Its words appear as Genie says them. */
  const [said, setSaid] = useState(1);
  const newFrom = useRef(0);
  const busy = status === "submitted" || status === "streaming";

  // The cart is read again each time a tool finishes, so the ticket follows Genie's work.
  const finishedTools = messages
    .flatMap((m) => m.parts)
    .filter((p) => isToolUIPart(p) && p.state === "output-available").length;
  useEffect(onCartChange, [finishedTools, onCartChange]);
  useEffect(() => {
    // The braces matter: newer browsers return a promise here, which React would treat as a cleanup function.
    if (messages.length) end.current?.scrollIntoView({ block: "end" });
  }, [messages, status, said]);
  useEffect(() => {
    // On a phone the keyboard shrinks the page, which would hide the newest message.
    const stayAtEnd = () => { if (messages.length) end.current?.scrollIntoView({ block: "end" }); };
    window.addEventListener("resize", stayAtEnd);
    return () => window.removeEventListener("resize", stayAtEnd);
  }, [messages.length]);

  const empty = messages.length === 0;
  useEffect(() => {
    // Only a shortcut: if it cannot be loaded, the user can still type.
    if (!empty) return;
    api<Usual | null>("/usual").then(setUsual, () => setUsual(null));
    api<{ cuisines_in_city: string[] }>("/restaurants?limit=1").then((found) => setCuisines(found.cuisines_in_city), () => setCuisines([]));
  }, [empty, profile.city]);

  const [aloud, setAloud] = useSaved("voice-replies", true);
  const [handsFree, setHandsFree] = useSaved("voice-keep-listening", true);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [voice, setVoice] = useState<"off" | "greeting" | "listening" | "understanding" | "preparing" | "speaking">("off");
  const [voiceProblem, setVoiceProblem] = useState("");
  const [wakes, setWakes] = useSaved("voice-wake-word", false);
  const [needsClick, setNeedsClick] = useState(false);
  const [overheard, setOverheard] = useState("");
  const inFront = useInFront();
  const listening = useRef<Listening | null>(null);
  const spokenTurn = useRef(false);
  /** Kept for "Try again": the server never lets a spoken message place an order. */
  const lastWasSpoken = useRef(true);
  useEffect(() => () => {
    listening.current?.cancel();
    stopSpeaking();
  }, []);

  useEffect(() => {
    // A spoken question gets a spoken answer, once the whole reply is there.
    if (busy || !spokenTurn.current) return;
    const last = messages.at(-1);
    if (status === "error" || !aloud) setSaid(1);
    if (last?.role !== "assistant") return;
    spokenTurn.current = false;
    if (status !== "ready") return;
    const ordered = last.parts.some((p) => isToolUIPart(p) && getToolName(p) === "place_order");
    const carryOn = () => handsFree && !ordered && void startListening(true);
    if (!aloud) return void carryOn();
    setVoice("preparing");
    void speak(textOf(last), (part) => {
      setVoice("speaking");
      setSaid(part);
    }).then((whole) => {
      setSaid(1);
      setVoice((now) => (now === "speaking" || now === "preparing" ? "off" : now));
      if (whole) carryOn();
    });
  }, [busy, status, messages]);

  /** Without a microphone nobody can call him, so then he is awake from the start. */
  const [asleep, setAsleep] = useState(() => !wokenBefore && canListen());
  const [canCall, setCanCall] = useState(canWake);
  useEffect(() => { wokenBefore ||= !asleep; }, [asleep]);
  /** When Genie started to rise from his lamp, or null. */
  const [lamp, setLamp] = useState<number | null>(null);
  const [lampLeaves, setLampLeaves] = useState(false);
  useEffect(() => {
    // The scene stays while he greets, and leaves once he listens.
    if (lamp === null || voice === "greeting") return;
    const wait = Math.max(300, lamp + LAMP_MS + (voice === "off" ? 1_500 : 0) - Date.now());
    const timers = [setTimeout(setLampLeaves, wait, true), setTimeout(closeLamp, wait + FLIGHT_MS)];
    return () => timers.forEach(clearTimeout);
  }, [lamp, voice]);
  const closeLamp = useCallback(() => {
    setLamp(null);
    setLampLeaves(false);
  }, []);

  const waiting = (wakes || ((asleep || lamp !== null) && canCall)) && canWake() && inFront && voice === "off" && !busy;
  useEffect(() => {
    if (!waiting) return;
    return waitForWakeWord({
      onCalled: () => {
        setOverheard("");
        chime();
        clearTimeout(rising.current); // He was tapped and called at once, so he answers only once.
        rising.current = undefined;
        // Only the first call plays the scene. After that he answers from his place in the chat.
        if (wokenBefore) return;
        setAsleep(false);
        setLamp(Date.now());
      },
      onRequest: (recording) => void startListening(true, recording),
      onNameOnly: () => void answerCall(),
      onHeard: setOverheard,
      onNeedsClick: setNeedsClick,
      onProblem: (message) => {
        setWakes(false);
        setCanCall(false);
        setVoiceProblem(message);
      },
    });
  }, [waiting, aloud]);

  /** Someone said only his name, so he answers and then listens. */
  async function answerCall() {
    setVoiceProblem("");
    if (aloud) {
      setVoice("greeting");
      if (!(await greet())) return setVoice((now) => (now === "greeting" ? "off" : now));
    }
    void startListening(true);
  }

  /** If Genie opened the microphone by itself, silence just closes it. */
  async function startListening(byItself = false, called?: Recording) {
    if (listening.current) return;
    setVoiceProblem("");
    setVoice("listening");
    const current = listen(() => setVoice("understanding"), called);
    listening.current = current;
    try {
      const heard = await current.text;
      const text = called ? afterWakeWord(heard) ?? heard : heard;
      listening.current = null;
      // Only "Hello Genie" so far: the user is waiting for him, so listen for the request.
      if (called && !text && !stoppedByUser.current) return void answerCall();
      setVoice("off");
      if (text) send(text, true);
      else if (!byItself && !stoppedByUser.current) setVoiceProblem("I didn't hear anything. Tap me and try again.");
    } catch (error) {
      listening.current = null;
      setVoice("off");
      setVoiceProblem(problemOf(error));
    }
    stoppedByUser.current = false;
  }
  const stoppedByUser = useRef(false);
  /** Set while Genie rises after a tap, before he speaks. */
  const rising = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(rising.current), []);

  function tapGenie() {
    if (voice === "listening") listening.current?.finish();
    else if (voice === "speaking" || voice === "preparing" || voice === "greeting") {
      stopSpeaking();
      void startListening();
    } else if (voice === "off" && !busy) void startListening();
  }
  function tapLamp() {
    chime(); // Also turns sound on, which phones allow only during a tap.
    setAsleep(false);
    setLamp(Date.now());
    rising.current = setTimeout(() => {
      rising.current = undefined;
      void answerCall();
    }, RISEN_MS);
  }
  /** For users who would rather type. */
  function wakeQuietly() {
    setAsleep(false);
    setVoiceProblem("");
  }
  function skipLamp() {
    if (asleep) return wakeQuietly();
    closeLamp();
    const early = rising.current !== undefined;
    clearTimeout(rising.current);
    rising.current = undefined;
    if (early || voice === "greeting") tapGenie();
  }
  function stopVoice() {
    stoppedByUser.current = true;
    listening.current?.cancel();
    stopSpeaking();
  }

  function send(text: string, spoken = false) {
    if (!text.trim() || busy) return;
    clearError();
    setAsleep(false);
    if (!spoken) stopVoice();
    stoppedByUser.current = false;
    setVoiceProblem("");
    setDraft("");
    spokenTurn.current = lastWasSpoken.current = spoken;
    newFrom.current = messages.length;
    setSaid(spoken && aloud ? 0 : 1);
    void sendMessage({ text: text.slice(0, 2000) }, { body: { spoken } });
  }

  function tryAgain() {
    clearError();
    spokenTurn.current = lastWasSpoken.current;
    newFrom.current = messages.findLastIndex((m) => m.role === "user");
    setSaid(lastWasSpoken.current && aloud ? 0 : 1);
    void regenerate({ body: { spoken: lastWasSpoken.current } });
  }

  useEffect(() => {
    if (!question) return;
    onAsked();
    send(question);
  }, [question]);

  const [placeNote, setPlaceNote] = useState("");
  async function useMyLocation() {
    setPlaceNote("Finding you…");
    try {
      const { note, ...place } = await findMe();
      onProfile(await api<Profile>("/profile", "PUT", { ...profile, ...place }));
      setPlaceNote(note);
    } catch (e) {
      setPlaceNote(messageOf(e));
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    send(draft);
  }

  function startAgain() {
    stopVoice();
    clearError();
    setResetError("");
    api("/chat", "DELETE").then(() => setMessages([]), (e) => setResetError(messageOf(e)));
  }

  const problem = voiceProblem || resetError || (error && messageOf(error));
  const mood: Mood = voice === "listening" ? "listening" : voice === "speaking" || voice === "greeting" ? "speaking" : busy || voice === "understanding" || voice === "preparing" ? "thinking" : "idle";
  const saying =
    voice === "listening" ? "I'm listening. Take your time, I'll wait till you finish."
    : voice === "greeting" ? GREETING
    : voice === "understanding" ? "Got it, one second…"
    : voice === "preparing" ? "Clearing my throat…"
    : voice === "speaking" ? "Tap me to jump in"
    : status === "submitted" ? "Hmm, let me see…"
    : status === "streaming" ? "On it…"
    : waiting && needsClick ? "Click anywhere once, then just say \"Hello Genie\""
    : waiting && overheard ? `I heard "${overheard.slice(-40)}". Say "Hello Genie" to call me.`
    : waiting ? "Say \"Hello Genie\", or tap me"
    : canListen() ? "Tap me and talk" : "";
  const moment = momentNow();
  const genie = (
    <button type="button" className={asleep || lamp !== null ? "genie-button away" : "genie-button"} disabled={!canListen() || busy || voice === "understanding"} onClick={tapGenie}
      aria-label={voice === "listening" ? "I have finished speaking" : "Talk to Genie"}>
      <Genie mood={mood} />
    </button>
  );
  const callable = canWake() && canCall;
  const wakeUp = (
    <>
      <p>Shh… Genie is asleep in his lamp</p>
      <h2 id="lamp-title">{callable ? <>Say “Hello Genie” to wake him up</> : "Tap the lamp to wake him up"}</h2>
      <p role="status">
        {!callable ? voiceProblem
          : needsClick ? "Click anywhere once first, so that I can hear you."
          : overheard ? `I heard “${overheard.slice(-40)}”. Try “Hello Genie”.`
          : "Or tap the lamp."}
      </p>
      <button type="button" className="link" onClick={wakeQuietly}>I'll type instead</button>
      {callable && <small>Your browser's speech service (Google's, in Chrome) listens for “Hello Genie” until he wakes up.</small>}
    </>
  );
  return (
    <main className={empty ? "chat fresh" : "chat"}>
      {(asleep || lamp !== null) && (
        <Lamp asleep={asleep} message={wakeUp} onTap={tapLamp} mood={mood} leaving={lampLeaves} words={asleep || voice === "off" ? "" : voice === "listening" ? "I'm listening…" : saying}
          onSkip={skipLamp} />
      )}
      <div className="messages">
        {empty && (
          <div className="welcome">
            {genie}
            <p className="saying" role="status">{saying}</p>
            <h1>{moment.hello}{profile.name ? `, ${profile.name}` : ""}! Kya khaoge?</h1>
            <div className="starters">
              {usual && !usual.problems.length && (
                <button className="usual" onClick={() => send(usual.times_ordered > 1 ? "Order my usual" : "Order the same as last time")}>
                  <strong>{usual.times_ordered > 1 ? "Your usual" : "Same as last time"} from {usual.restaurant.name}?</strong>
                  <small>{usual.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</small>
                </button>
              )}
              {moment.ideas.map((text) => <button key={text} onClick={() => send(text)}>{text}</button>)}
            </div>
            {cuisines.length > 0 && (
              <div className="cuisines">
                {cuisines.map((name) => (
                  <button key={name} onClick={() => send(`I'm in the mood for ${/food|desserts/i.test(name) ? name.toLowerCase() : `${name} food`}`)}><FoodArt name={name} />{name}</button>
                ))}
              </div>
            )}
            <div className="place">
              <span>📍 {profile.city ? `Delivering in ${profile.city}` : "No city chosen yet"}</span>
              <button className="link" onClick={useMyLocation}>{profile.location ? "Update my location" : "Use my real location"}</button>
            </div>
            <p className="promise" role="status">
              {placeNote}{" "}
              {profile.allergens.length > 0 && `Dishes with ${profile.allergens.join(", ").replaceAll("_", " ")} stay hidden.`}
            </p>
          </div>
        )}
        {messages.map((message, i) => (
          <Message key={message.id} message={message} latest={i === messages.length - 1} said={i > newFrom.current ? said : 1} busy={busy} onReply={send} />
        ))}
        {problem && <p role="alert" className="error">{problem}</p>}
        {error && !busy && <button className="quiet again" onClick={tryAgain}>Try again</button>}
        <div ref={end} />
      </div>
      <div className="dock">
        {!empty && <p className="saying" role="status">{saying}</p>}
        <form className="composer" onSubmit={submit}>
          {!empty && genie}
          <input
            aria-label="Message Genie"
            placeholder={voice === "listening" ? "Listening…" : "Or type it here"}
            maxLength={2000}
            enterKeyHint="send"
            autoComplete="off"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          {voice === "listening" || voice === "greeting" || voice === "speaking" || voice === "preparing"
            ? <button type="button" onClick={stopVoice}>Stop</button>
            : <button disabled={busy || !draft.trim()}>Send</button>}
        </form>
        <div className="options">
          {canListen() && <Switch label="Speak replies" on={aloud} onChange={(on) => { if (!on) stopSpeaking(); setAloud(on); }} />}
          {canListen() && <Switch label="Keep the conversation going" short="Keep listening" on={handsFree} onChange={setHandsFree} />}
          {canListen() && canWake() && <Switch label="Wake on &quot;Hello Genie&quot;" on={wakes} onChange={(on) => { setVoiceProblem(""); setWakes(on); }} />}
          {!empty && <button type="button" className="link" disabled={busy} onClick={startAgain}>New chat</button>}
        </div>
        {wakes && canWake() && <small className="wake-note">While this is on and this tab is open in front, your browser's speech service (Google's, in Chrome) hears the microphone to spot "Hello Genie".</small>}
      </div>
    </main>
  );
}

function Switch({ label, short, on, onChange }: { label: string; short?: string; on: boolean; onChange: (on: boolean) => void }) {
  return <label className="switch"><input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} aria-label={label} /><span className={short && "long"}>{label}</span>{short && <span className="short">{short}</span>}</label>;
}

/** Whether this tab is the one on screen. Genie never listens from a hidden tab. */
function useInFront() {
  const [inFront, setInFront] = useState(!document.hidden);
  useEffect(() => {
    const update = () => setInFront(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return inFront;
}

/** An on or off choice remembered in this browser. */
function useSaved(key: string, initial: boolean) {
  const [value, setValue] = useState(() => (localStorage.getItem(key) ?? (initial ? "on" : "off")) === "on");
  return [value, (next: boolean) => { localStorage.setItem(key, next ? "on" : "off"); setValue(next); }] as const;
}

interface MessageProps {
  message: UIMessage;
  latest: boolean;
  said: number;
  busy: boolean;
  onReply: (text: string) => void;
}

const MARK = { veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" };

function Message({ message, latest, said, busy, onReply }: MessageProps) {
  if (message.role === "user") return <div className="message user">{textOf(message)}</div>;

  const tools = message.parts.filter(isToolUIPart);
  const text = textOf(message);
  const awaiting = latest && !busy && said > 0; // The buttons come with the voice, not before it.
  const placed = tools.map((p) => (getToolName(p) === "place_order" ? resultOf(p)?.order : null)).find(Boolean);
  const lastCheckout = tools.filter((p) => ["preview_order", "place_order"].includes(getToolName(p)) && resultOf(p)).at(-1);
  const checkout = awaiting && lastCheckout ? resultOf(lastCheckout) : null;
  const bill: Cart | null = checkout?.confirmation_id ? (checkout.cart ?? null) : null;
  const picks = awaiting && !lastCheckout ? picksIn(text, tools.map(resultOf)) : [];

  return (
    <div className="message genie">
      <ToolTraces parts={tools} busy={latest && busy} />
      {text && said > 0 && <div className="bubble"><RichText text={saidSoFar(text, said)} /></div>}
      {picks.length > 0 && (
        <div className="picks">
          {picks.map((dish) => (
            <button key={dish.id} className="pick" onClick={() => onReply(`I'll take the ${dish.name} from ${dish.restaurant_name}`)}>
              <FoodArt name={dish.name} />
              <span className={`mark ${dish.veg_type}`} role="img" aria-label={MARK[dish.veg_type]} />
              <strong>{dish.name}</strong>
              <span className="where">{dish.restaurant_name}</span>
              <span className="facts">
                <b>₹{dish.price}</b>
                {dish.eta_minutes !== null && <span>{Math.round(dish.eta_minutes)} min</span>}
                {dish.spice_level > 0 && <span className="spice" role="img" aria-label={`Spice ${dish.spice_level} of 5`}>{"🌶".repeat(dish.spice_level)}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
      {placed && <OrderCard initial={placed} />}
      {checkout?.confirmation_id && (
        <section className="bill" aria-label="Your order">
          {bill && (
            <p><span>{bill.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</span><b className="amount">₹{bill.total}</b></p>
          )}
          <div className="answer">
            <button onClick={() => onReply("Yes, place the order")}>Yes, place the order</button>
            <button className="quiet" onClick={() => onReply("No, not yet")}>Not yet</button>
          </div>
        </section>
      )}
    </div>
  );
}
