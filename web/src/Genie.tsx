export type Mood = "idle" | "listening" | "thinking" | "speaking";

/** Genie. The mouth and the rings follow --level, the loudness that voice.ts sets while sound plays or is recorded. */
export function Genie({ mood = "idle" }: { mood?: Mood }) {
  return (
    <span className={`genie-face ${mood}`} aria-hidden="true">
      <i className="ring" /><i className="ring wide" />
      <svg viewBox="0 0 200 216">
        <path className="smoke" d="M58 142c-6 34 34 32 42 48 6 14-10 22-24 14 20 20 66 10 62-20-3-20 8-26 6-44z" />
        <ellipse className="skin" cx="46" cy="112" rx="11" ry="14" /><ellipse className="skin" cx="154" cy="112" rx="11" ry="14" />
        <rect className="skin" x="46" y="54" width="108" height="108" rx="52" />
        <circle className="jewel" cx="46" cy="130" r="5" /><circle className="jewel" cx="154" cy="130" r="5" />
        <path className="turban" d="M40 88C32 44 64 18 100 18s68 26 60 70c-30-18-90-18-120 0z" />
        <path className="fold" d="M46 72c30-24 62-34 94-38M62 40c30 2 66 14 94 36" />
        <path className="plume" d="M100 30C88 18 90 4 104 0c8 12 6 22-4 30z" /><circle className="jewel" cx="100" cy="46" r="9" />
        <g className="eyes">
          <ellipse cx="78" cy="106" rx="11" ry="13" fill="#fff" /><ellipse cx="122" cy="106" rx="11" ry="13" fill="#fff" />
          <g className="pupils"><circle cx="79" cy="107" r="6" /><circle cx="121" cy="107" r="6" /></g>
        </g>
        <ellipse className="mouth" cx="100" cy="141" rx="13" ry="8" />
        <path className="moustache" d="M100 128c-8-9-24-7-33 5-3 4-8 4-11 0 2 12 30 13 44 3 14 10 42 9 44-3-3 4-8 4-11 0-9-12-25-14-33-5z" />
      </svg>
    </span>
  );
}
