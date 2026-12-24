import type { ReactNode } from "react";

// Small drawings in Genie's colours. The menu has no photos, and a made-up photo would mislead.
const STEAM = <path d="M36 20c-4-5 4-8 0-13M50 18c-4-5 4-8 0-13M64 20c-4-5 4-8 0-13" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />;
const bowl = (fill: string, rim: string) => (
  <><path d="M14 50h72c0 22-14 36-36 36S14 72 14 50z" fill={fill} /><path d="M10 46h80v8H10z" fill={rim} /><path d="M34 86h32v6H34z" fill={rim} /></>
);

const ART = {
  biryani: { tint: "#ffd36b", art: <>{STEAM}<path d="M20 46c4-20 56-20 60 0z" fill="#fff6dc" /><path d="M32 36l8 4M50 31l7 5M62 38l8-3" stroke="#e07b00" strokeWidth="4" strokeLinecap="round" /><circle cx="47" cy="40" r="4" fill="#0b7a4b" />{bowl("#8c1d40", "#3d0a20")}<circle cx="50" cy="68" r="6" fill="#ffc12e" /></> },
  rice: { tint: "#bfe8cf", art: <>{STEAM}<path d="M20 46c4-20 56-20 60 0z" fill="#fff" /><path d="M34 38h7M52 33h7M60 41h7" stroke="#e8505b" strokeWidth="4" strokeLinecap="round" /><path d="M44 42h6" stroke="#0b7a4b" strokeWidth="4" strokeLinecap="round" />{bowl("#0b7a4b", "#075133")}</> },
  noodles: { tint: "#ffb3a7", art: <><path d="M58 44L78 4M68 46L90 10" stroke="#3d0a20" strokeWidth="4" strokeLinecap="round" /><path d="M20 46c0-14 12-14 12 0 0-18 14-18 14 0 0-18 14-18 14 0 0-14 14-14 18 0" fill="none" stroke="#ffc12e" strokeWidth="6" strokeLinecap="round" /><circle cx="38" cy="36" r="4" fill="#0b7a4b" />{bowl("#d3175c", "#7d0b35")}</> },
  curry: { tint: "#ffc59a", art: <>{STEAM}<ellipse cx="50" cy="48" rx="36" ry="13" fill="#d9480f" /><rect x="32" y="40" width="13" height="10" rx="2" fill="#fff6dc" /><rect x="52" y="44" width="13" height="10" rx="2" fill="#fff6dc" /><path d="M46 38c4-5 9-3 9 1-4 2-7 2-9-1z" fill="#0b7a4b" /><path d="M12 50c2 24 16 36 38 36s36-12 38-36c-8 16-68 16-76 0z" fill="#3d0a20" /><path d="M12 50c-8 0-8 12 2 12M88 50c8 0 8 12-2 12" fill="none" stroke="#3d0a20" strokeWidth="5" /></> },
  dosa: { tint: "#ffe08a", art: <><ellipse cx="50" cy="66" rx="42" ry="20" fill="#0b7a4b" /><ellipse cx="50" cy="63" rx="36" ry="15" fill="#12a566" /><path d="M10 58L74 26c9-4 16 8 8 14L24 70c-9 4-20-6-14-12z" fill="#e8940c" /><path d="M18 60L76 31" stroke="#ffc862" strokeWidth="5" strokeLinecap="round" /><circle cx="68" cy="66" r="9" fill="#fff" /><circle cx="68" cy="66" r="5" fill="#f3f0dc" /></> },
  idli: { tint: "#d5ecff", art: <><ellipse cx="50" cy="70" rx="42" ry="17" fill="#3d0a20" /><ellipse cx="50" cy="66" rx="36" ry="12" fill="#0b7a4b" /><ellipse cx="34" cy="56" rx="19" ry="12" fill="#fff" /><ellipse cx="64" cy="58" rx="19" ry="12" fill="#fff" /><ellipse cx="50" cy="42" rx="19" ry="12" fill="#fff" /><path d="M44 38c4-4 8-3 9 1-4 2-7 2-9-1z" fill="#0b7a4b" /></> },
  chaat: { tint: "#ffc7dc", art: <><path d="M12 54h76L76 86H24z" fill="#d3175c" /><path d="M24 54l4 32M40 54l2 32M60 54l-2 32M76 54l-4 32" stroke="#fff" strokeWidth="4" /><circle cx="28" cy="44" r="13" fill="#f0a32b" /><circle cx="50" cy="38" r="14" fill="#ffc12e" /><circle cx="72" cy="44" r="13" fill="#f0a32b" /><circle cx="50" cy="34" r="5" fill="#0b7a4b" /><circle cx="29" cy="40" r="4" fill="#8c1d40" /><circle cx="72" cy="40" r="4" fill="#8c1d40" /></> },
  pav: { tint: "#ffd9a8", art: <><path d="M16 46c0-34 68-34 68 0z" fill="#d97a1e" /><path d="M12 48c8-8 12 6 20 0s12 6 19 0 12 6 19 0 12 4 18 0v8H12z" fill="#12a566" /><rect x="16" y="54" width="68" height="12" rx="6" fill="#7a2e10" /><path d="M16 68h68c0 12-6 16-14 16H30c-8 0-14-4-14-16z" fill="#d97a1e" /><path d="M36 30l4 2M52 25l4 1M64 33l4 2" stroke="#fff6dc" strokeWidth="4" strokeLinecap="round" /></> },
  sweet: { tint: "#ffcfe0", art: <><circle cx="36" cy="42" r="16" fill="#9c4a16" /><circle cx="64" cy="42" r="16" fill="#9c4a16" /><circle cx="50" cy="32" r="16" fill="#b85c20" /><path d="M42 24c3-4 7-5 11-4" stroke="#f0b37a" strokeWidth="4" strokeLinecap="round" fill="none" /><path d="M48 32l6 3" stroke="#12a566" strokeWidth="4" strokeLinecap="round" />{bowl("#ffc12e", "#d98a00")}</> },
  custard: { tint: "#fff0b8", art: <><path d="M18 46c6-18 58-18 64 0z" fill="#ffe27a" /><circle cx="36" cy="38" r="7" fill="#e8363f" /><circle cx="52" cy="33" r="7" fill="#7b3fa0" /><circle cx="66" cy="39" r="7" fill="#12a566" />{bowl("#ffffff", "#e3b9c8")}</> },
  brownie: { tint: "#e9cdb8", art: <><ellipse cx="50" cy="72" rx="42" ry="16" fill="#fff" /><path d="M20 44l30-12 32 10-30 14z" fill="#8a4a24" /><path d="M20 44l32 12v20L20 62z" fill="#5a2a10" /><path d="M52 56l30-14v18L52 76z" fill="#6e3516" /><path d="M36 42l6-3M52 46l7-3M58 38l5 2" stroke="#ffc12e" strokeWidth="4" strokeLinecap="round" /></> },
  salad: { tint: "#cdeeb9", art: <><path d="M18 46c-2-20 16-24 22-8 2-20 24-20 24-2 10-10 22-2 18 10z" fill="#12a566" /><circle cx="42" cy="38" r="7" fill="#e8363f" /><circle cx="64" cy="42" r="6" fill="#ffc12e" /><path d="M28 42c0-8 4-10 6-12" stroke="#cdeeb9" strokeWidth="3" fill="none" />{bowl("#f7efe0", "#c9a877")}</> },
  fish: { tint: "#b9e6ec", art: <><ellipse cx="50" cy="60" rx="42" ry="24" fill="#fff" /><path d="M18 58c12-22 38-22 50-4l16-12c-2 10-2 20 0 30L68 62c-12 18-38 16-50-4z" fill="#e8710a" /><circle cx="31" cy="54" r="4" fill="#3d0a20" /><path d="M44 46c4 8 4 14 0 22M54 48c4 6 4 12 0 18" stroke="#ffc98f" strokeWidth="4" fill="none" strokeLinecap="round" /></> },
} satisfies Record<string, { tint: string; art: ReactNode }>;
type Kind = keyof typeof ART;

/** From the most specific word to the least. Cuisine names are included, so one list serves both. */
const KINDS: [RegExp, Kind][] = [
  [/biryani/i, "biryani"], [/noodles|chinese/i, "noodles"], [/dosa|upma|south indian/i, "dosa"], [/idli|medu vada/i, "idli"],
  [/pav|dabeli|roll|burger/i, "pav"], [/puri|chaat|street/i, "chaat"], [/custard|rasmalai/i, "custard"], [/brownie|chikki/i, "brownie"], [/jamun|dessert/i, "sweet"],
  [/salad|bowl|healthy/i, "salad"], [/fish|prawn|crab|seafood/i, "fish"], [/rice|khichdi|thali/i, "rice"],
];

/** A drawing that suits a dish or cuisine name. */
export function FoodArt({ name }: { name: string }) {
  const { tint, art } = ART[KINDS.find(([words]) => words.test(name))?.[1] ?? "curry"];
  return <span className="art" style={{ background: tint }} aria-hidden="true"><svg viewBox="0 0 100 100">{art}</svg></span>;
}
