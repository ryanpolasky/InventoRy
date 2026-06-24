import type { GradedCard } from "./types";
import overrides from "@/data/holo-bounds.json";

// how the foil is laid out on the card:
//   full    - the whole card is foil (full-art / secret / rainbow / etc.)
//   window  - only the artwork window foils (the classic holo rare)
//   reverse - everything EXCEPT the artwork window foils (reverse holo)
//   none    - matte, no foil
export type HoloType = "full" | "window" | "reverse" | "none";

// the artwork window, as a fraction of the card face, measured from the TOP-LEFT
// (x,y = top-left corner; w,h = size). only meaningful for window/reverse.
export type HoloWindow = { x: number; y: number; w: number; h: number };

export type HoloConfig = { type: HoloType; window: HoloWindow };

// per-card overrides authored in /admin/holo (id -> partial config). lets you
// fix the heuristic's guess and dial in the exact window per card.
type HoloOverride = { type?: HoloType; window?: HoloWindow };
const OVERRIDES = overrides as Record<string, HoloOverride>;

// rarities whose whole face is foil.
const FULL_RARITIES = new Set([
  "art rare",
  "special art rare",
  "illustration rare",
  "special illustration rare",
  "secret rare",
  "hyper rare",
  "ultra rare",
  "radiant rare",
  "shiny holo rare",
  "super rare",
  "classic collection",
]);
// rarities whose foil is confined to the artwork window (classic holo).
const WINDOW_RARITIES = new Set(["holo rare"]);

// the default artwork window (top-left origin, fractions of the card face), tuned
// on a standard card in the /admin/holo editor. `window` holo foils INSIDE this
// box; `reverse` holo foils everything OUTSIDE it (the shader inverts this same
// rect). per-card overrides in holo-bounds.json win over this.
export const DEFAULT_WINDOW: HoloWindow = { x: 0.102, y: 0.112, w: 0.804, h: 0.405 };

export function defaultWindowFor(): HoloWindow {
  return { ...DEFAULT_WINDOW };
}

// the heuristic guess for a card's foil layout, before any per-card override.
export function holoTypeFor(
  card: Pick<GradedCard, "itemType" | "subType" | "rarity">,
): HoloType {
  if (card.itemType !== "card") return "none";
  const sub = card.subType?.toLowerCase() ?? "";
  const rarity = card.rarity?.toLowerCase().trim() ?? "";
  const foil = sub.includes("holo") || sub.includes("foil");

  if (sub.includes("reverse")) return "reverse";
  if (FULL_RARITIES.has(rarity)) return "full";
  if (WINDOW_RARITIES.has(rarity)) return "window";
  // vintage holo rares (e.g. Base Set Charizard) read as "Rare" + a holo finish.
  if (rarity === "rare" && foil) return "window";
  // foil commons/uncommons/promos with no clearer signal: default to full (the
  // least wrong look) - fix individually in the editor if they're reverse/window.
  if (foil) return "full";
  if (/secret|hyper|illustration|radiant|rainbow|gold/.test(rarity)) return "full";
  return "none";
}

// final config for a card: heuristic, then per-card override on top.
export function holoConfigFor(card: GradedCard): HoloConfig {
  const ov = OVERRIDES[card.id];
  const type = ov?.type ?? holoTypeFor(card);
  const window = ov?.window ?? defaultWindowFor();
  return { type, window };
}

export function isHoloCard(card: GradedCard): boolean {
  return holoConfigFor(card).type !== "none";
}
