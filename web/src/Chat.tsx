import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, messageOf, type Profile } from "./api";
import { OrderCard } from "./OrderCard";
import { RichText } from "./RichText";
import { resultOf, ToolTrace } from "./ToolTrace";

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
  prepareSendMessagesRequest: ({ messages }) => ({ body: { text: textOf(messages.at(-1)) } }),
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

  function send(text: string) {
    if (!text.trim() || busy) return;
    clearError();
    setDraft("");
    void sendMessage({ text });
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

  const problem = resetError || (error && messageOf(error));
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
          placeholder="Tell Genie what you want to eat"
          maxLength={2000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button disabled={busy || !draft.trim()}>Send</button>
        {messages.length > 0 && <button type="button" className="link" disabled={busy} onClick={startAgain}>New chat</button>}
      </form>
    </main>
  );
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
