import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, messageOf, type Profile } from "./api";
import { OrderCard } from "./OrderCard";
import { RichText } from "./RichText";
import { resultOf, ToolTrace } from "./ToolTrace";
import { canListen, speak, stopSpeaking, useListening, type VoiceLanguage } from "./voice";

const STARTERS = [
  "Something spicy under ₹300 that arrives in 30 minutes",
  "Kuch halka lunch, 250 ke andar",
  "What is good for right now?",
];

interface Usual { times_ordered: number; items: { name: string; quantity: number }[]; problems: unknown[] }

const textOf = (message?: UIMessage) => message?.parts.map((p) => (p.type === "text" ? p.text : "")).join("") ?? "";

// Only the new message is sent. The server keeps the conversation.
const transport = new DefaultChatTransport({
  api: "/api/chat",
  prepareSendMessagesRequest: ({ messages, body }) => ({ body: { text: textOf(messages.at(-1)), spoken: body?.spoken === true } }),
});

interface Props {
  profile: Profile;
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

function Conversation({ history, profile, onCartChange }: Props & { history: UIMessage[] }) {
  const { messages, sendMessage, setMessages, status, error, clearError } = useChat({ messages: history, transport });
  const [draft, setDraft] = useState("");
  const [resetError, setResetError] = useState("");
  const [usual, setUsual] = useState<Usual | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  // The cart is read again each time a tool finishes, so the ticket follows Genie's work.
  const finishedTools = messages
    .flatMap((m) => m.parts)
    .filter((p) => isToolUIPart(p) && p.state === "output-available").length;
  useEffect(onCartChange, [finishedTools, onCartChange]);
  useEffect(() => {
    // The braces matter: newer browsers return a promise here, which React would treat as a cleanup function.
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

  const empty = messages.length === 0;
  useEffect(() => {
    // Only a shortcut: if it cannot be loaded, the user can still type.
    if (empty) api<Usual | null>("/usual").then(setUsual, () => setUsual(null));
  }, [empty]);

  const [language, setLanguage] = useSaved<VoiceLanguage>("voice-language", "en-IN");
  const [aloud, setAloud] = useSaved<"on" | "off">("voice-replies", "on");
  const [voiceProblem, setVoiceProblem] = useState("");
  const replyAloud = useRef(false);
  const voice = useListening({
    onHearing: setDraft,
    onHeard: (text) => (text ? send(text, true) : setDraft("")),
    onProblem: setVoiceProblem,
  });
  useEffect(() => stopSpeaking, []);
  useEffect(() => {
    // A spoken question gets a spoken answer, once the whole reply is there.
    if (busy || !replyAloud.current) return;
    const last = messages.at(-1);
    if (last?.role !== "assistant") return;
    replyAloud.current = false;
    if (aloud === "on" && status === "ready") speak(textOf(last));
  }, [busy, status, messages, aloud]);

  function send(text: string, spoken = false) {
    if (!text.trim() || busy) return;
    clearError();
    stopSpeaking();
    setVoiceProblem("");
    setDraft("");
    replyAloud.current = spoken;
    void sendMessage({ text: text.slice(0, 2000) }, { body: { spoken } });
  }

  function toggleMicrophone() {
    setVoiceProblem("");
    if (voice.listening) voice.stop();
    else voice.start(language);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    send(draft);
  }

  function startAgain() {
    clearError();
    setResetError("");
    api("/chat", "DELETE").then(() => setMessages([]), (e) => setResetError(messageOf(e)));
  }

  const problem = voiceProblem || resetError || (error && messageOf(error));
  return (
    <main className="chat">
      <div className="messages">
        {!messages.length && (
          <div className="welcome">
            <h1>What are you in the mood for{profile.name ? `, ${profile.name}` : ""}?</h1>
            <p className="muted">
              Delivering in {profile.city ?? "no city yet: set one in your profile"}.{" "}
              {profile.allergens.length > 0 && `Always hidden: dishes with ${profile.allergens.join(", ").replaceAll("_", " ")}.`}
            </p>
            <div className="starters">
              {usual && !usual.problems.length && (
                <button className="quiet" onClick={() => send(usual.times_ordered > 1 ? "Order my usual" : "Order the same as last time")}>
                  {usual.times_ordered > 1 ? "My usual" : "Same as last time"}: {usual.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}
                </button>
              )}
              {STARTERS.map((text) => <button key={text} className="quiet" onClick={() => send(text)}>{text}</button>)}
            </div>
          </div>
        )}
        {messages.map((message, i) => (
          <Message key={message.id} message={message} awaiting={i === messages.length - 1 && !busy} onReply={send} />
        ))}
        {status === "submitted" && <p className="muted" role="status">Genie is thinking…</p>}
        {problem && <p role="alert" className="error">{problem}</p>}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={submit}>
        <input
          aria-label="Message Genie"
          placeholder={voice.listening ? "Listening… speak now" : "Tell Genie what you want to eat"}
          maxLength={2000}
          readOnly={voice.listening}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        {canListen() && (
          <button
            type="button"
            className={voice.listening ? "mic on" : "mic quiet"}
            aria-label={voice.listening ? "Stop listening" : "Speak to Genie"}
            aria-pressed={voice.listening}
            disabled={busy}
            onClick={toggleMicrophone}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </button>
        )}
        <button disabled={busy || voice.listening || !draft.trim()}>Send</button>
        {messages.length > 0 && <button type="button" className="link" disabled={busy} onClick={startAgain}>New chat</button>}
      </form>
      {canListen() && (
        <div className="voice">
          <label>
            Speak in
            <select value={language} disabled={voice.listening} onChange={(e) => setLanguage(e.target.value as VoiceLanguage)}>
              <option value="en-IN">English</option>
              <option value="hi-IN">हिन्दी / Hinglish</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={aloud === "on"}
              onChange={(e) => {
                if (!e.target.checked) stopSpeaking();
                setAloud(e.target.checked ? "on" : "off");
              }}
            />
            Read answers aloud
          </label>
          <span>Orders always need a tap.</span>
        </div>
      )}
    </main>
  );
}

/** A choice remembered in this browser. */
function useSaved<T extends string>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => (localStorage.getItem(key) as T | null) ?? initial);
  return [value, (next: T) => { localStorage.setItem(key, next); setValue(next); }] as const;
}

interface MessageProps {
  message: UIMessage;
  awaiting: boolean;
  onReply: (text: string) => void;
}

function Message({ message, awaiting, onReply }: MessageProps) {
  if (message.role === "user") return <div className="message user">{textOf(message)}</div>;

  const tools = message.parts.filter(isToolUIPart);
  const placed = tools.map((p) => (getToolName(p) === "place_order" ? resultOf(p)?.order : null)).find(Boolean);
  const lastCheckout = tools.filter((p) => ["preview_order", "place_order"].includes(getToolName(p)) && resultOf(p)).at(-1);
  const needsAnswer = awaiting && lastCheckout && resultOf(lastCheckout).confirmation_id;

  return (
    <div className="message genie">
      {message.parts.map((part, i) => {
        if (part.type === "text") return <RichText key={i} text={part.text} />;
        if (isToolUIPart(part)) return <ToolTrace key={i} part={part} />;
        return null;
      })}
      {placed && <OrderCard initial={placed} />}
      {needsAnswer && (
        <div className="answer">
          <button onClick={() => onReply("Yes, place the order")}>Yes, place the order</button>
          <button className="quiet" onClick={() => onReply("No, not yet")}>Not yet</button>
        </div>
      )}
    </div>
  );
}
