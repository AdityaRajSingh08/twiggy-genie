import { useEffect } from "react";
import { Genie, type Mood } from "./Genie";

interface Props {
  mood: Mood;
  words: string;
  /** The scene is fading out. */
  leaving: boolean;
  onSkip: () => void;
}

/** Someone called Genie: smoke pours out of a magic lamp, and he rises from it. A click or Escape skips it. */
export function Lamp({ mood, words, leaving, onSkip }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onSkip();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip]);
  return (
    <div className={leaving ? "lamp-scene leaving" : "lamp-scene"} onClick={onSkip}>
      <div className="lamp-stage" aria-hidden="true">
        {STARS.map(([left, top, delay]) => <i key={left} className="star" style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${delay}s` }} />)}
        <svg className="lamp" viewBox="0 0 360 440">
          <path className="trail" d="M57 330C14 280 62 240 116 246c36 4 50-14 46-46l34 4c6 48-36 78-82 72-40-6-52 16-38 50z" />
          {[0, 1, 2, 3, 4].map((n) => <circle key={n} className="puff" cx="64" cy="322" r={11 + n * 3} style={{ animationDelay: `${n * 0.13}s` }} />)}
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
        <div className="risen"><Genie mood={mood} /></div>
      </div>
      <p className="lamp-words" role="status">{words}</p>
    </div>
  );
}

/** Left and top in percent of the stage, and when each starts to twinkle. */
const STARS = [[4, 20, 0.5], [14, 46, 1.1], [22, 6, 0.8], [80, 4, 0.6], [92, 28, 1], [97, 58, 0.7], [86, 70, 1.3]] as const;
