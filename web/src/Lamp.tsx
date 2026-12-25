import { useEffect, useRef, useState, type ReactNode } from "react";
import { Genie, type Mood } from "./Genie";

interface Props {
  /** Genie is still inside. The lamp waits, with this message, until he is called or the lamp is tapped. */
  asleep: boolean;
  message: ReactNode;
  mood: Mood;
  words: string;
  /** The scene is over: Genie flies to his place in the chat while the night fades. */
  leaving: boolean;
  onTap: () => void;
  onSkip: () => void;
}

export const FLIGHT_MS = 750;

/** Genie's magic lamp. Smoke pours out of it when he is woken, he rises, greets the user and flies into the chat. */
export function Lamp({ asleep, message, mood, words, leaving, onTap, onSkip }: Props) {
  const genie = useRef<HTMLDivElement>(null);
  /** When the site opens, the night is there at once. Later calls fade it in. */
  const [opensSite] = useState(asleep);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onSkip();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip]);
  useEffect(() => {
    const from = genie.current?.getBoundingClientRect();
    const to = document.querySelector(".genie-button")?.getBoundingClientRect();
    if (!leaving || !from || !to || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    genie.current!.style.transformOrigin = "0 0";
    const x = to.left - from.left;
    const y = to.top - from.top;
    const size = to.width / from.width;
    genie.current!.animate(
      [
        { transform: "none" },
        { transform: `translate(${x * 0.35}px, ${y * 0.35 - 60}px) scale(${1 + (size - 1) * 0.35}) rotate(8deg)`, offset: 0.4 },
        { transform: `translate(${x}px, ${y}px) scale(${size})` },
      ],
      { duration: FLIGHT_MS, easing: "ease-in-out", fill: "forwards" },
    );
  }, [leaving]);

  return (
    <div className={`lamp-scene${opensSite ? "" : " fades-in"}${asleep ? " asleep" : ""}${leaving ? " leaving" : ""}`} onClick={asleep ? undefined : onSkip}
      {...(asleep && { role: "dialog", "aria-modal": true, "aria-labelledby": "lamp-title" })}>
      <div className="night" />
      <div className="lamp-stage">
        {STARS.map(([left, top, delay]) => <i key={left} className="star" style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${delay}s` }} />)}
        <svg className="lamp" viewBox="0 0 360 440" aria-hidden="true">
          {!asleep && <path className="trail" d="M57 330C14 280 62 240 116 246c36 4 50-14 46-46l34 4c6 48-36 78-82 72-40-6-52 16-38 50z" />}
          {!asleep && [0, 1, 2, 3, 4].map((n) => <circle key={n} className="puff" cx="64" cy="322" r={11 + n * 3} style={{ animationDelay: `${n * 0.13}s` }} />)}
          <g className="lamp-body">
            <path className="gold-deep" d="M262 344c62-34 88 30 40 46-18 6-36 2-48-6l6-12c12 8 26 10 36 4 20-12 2-40-28-18z" />
            <path className="gold" d="M46 324c18-4 34 0 44 14 10 12 24 14 40 8 44-16 96-14 134 6-4 40-42 62-92 62-46 0-74-20-88-48-8-18-20-30-38-42z" />
            <path className="gold-deep" d="M140 412h72l18 20H122z" />
            <path className="gold-light" d="M136 340c8-22 26-32 44-32s36 10 44 32c-28-8-60-8-88 0z" />
            <circle className="gold-deep" cx="180" cy="301" r="9" />
            <path className="shine" d="M112 366c16 20 38 28 62 28" />
            <circle className="jewel" cx="182" cy="372" r="8" /><circle className="jewel" cx="214" cy="366" r="6" /><circle className="jewel" cx="150" cy="370" r="6" />
          </g>
        </svg>
        {asleep
          ? <><div className="lamp-message">{message}</div><button type="button" className="lamp-button" aria-label="Wake Genie" autoFocus onClick={onTap} /></>
          : <div className="risen" ref={genie}><Genie mood={mood} /></div>}
      </div>
      <p className="lamp-words" role="status">{words}</p>
    </div>
  );
}

/** Left and top in percent of the stage, and when each starts to twinkle. */
const STARS = [[4, 20, 0.5], [14, 46, 1.1], [22, 6, 0.8], [80, 4, 0.6], [92, 28, 1], [97, 58, 0.7], [86, 70, 1.3]] as const;
