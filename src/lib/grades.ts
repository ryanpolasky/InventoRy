import type { GradeType } from "./types";

// per-company slab styling. `bar`/`barText` are the printed label colors,
// `body` is the printed *label* background (the acrylic case itself is a shared
// clear-ish white everywhere - see CASE_* in Slab.tsx / CardTile.tsx), `glow`
// is the accent the dom tile bleeds on hover.
export type SlabStyle = {
  bar: string;
  barText: string;
  trim: string;
  body: string;
  ink: string; // text printed on the label body
  glow: string;
  metalness: number;
  roughness: number;
  // opacity of the frosted case shell (the milky margins/edges in the 3D slab).
  // higher = more frosted/opaque (PSA); lower = clearer, more see-through plastic
  // (CGC / BGS).
  frost: number;
};

export const SLAB_STYLES: Record<GradeType, SlabStyle> = {
  psa: {
    bar: "#c8202f",
    barText: "#fdf6ec",
    trim: "#e7c14b",
    body: "#f6f6f8",
    ink: "#1a1712",
    glow: "#e0414f",
    metalness: 0.04,
    roughness: 0.42,
    frost: 0.28,
  },
  cgc_blue: {
    bar: "#1273c9",
    barText: "#f4f9ff",
    trim: "#0a4f8c",
    body: "#f6f7fa",
    ink: "#15202b",
    glow: "#3a96e8",
    metalness: 0.08,
    roughness: 0.38,
    frost: 0.14,
  },
  cgc_black: {
    // non-pristine CGC black label: black case + WHITE/silver foil (no gold).
    bar: "#0a0a0c",
    barText: "#f4f4f7",
    trim: "#d9dadf",
    body: "#0c0b0e",
    ink: "#eceef2",
    glow: "#d2d3da",
    metalness: 0.55,
    roughness: 0.26,
    frost: 0.14,
  },
  cgc_pristine: {
    // CGC black label PRISTINE 10: black case + GOLD foil (the original look).
    bar: "#0a0a0c",
    barText: "#eccf86",
    trim: "#caa75a",
    body: "#0c0b0e",
    ink: "#ecd9a6",
    glow: "#d8b46a",
    metalness: 0.55,
    roughness: 0.26,
    frost: 0.14,
  },
  bgs: {
    bar: "#16243f",
    barText: "#e9d9a0",
    trim: "#c9a227",
    body: "#f6f7fa",
    ink: "#16243f",
    glow: "#c9a227",
    metalness: 0.1,
    roughness: 0.36,
    frost: 0.14,
  },
  sgc: {
    bar: "#0b0b0d",
    barText: "#f2f2f2",
    trim: "#7e7e86",
    body: "#0d0d10",
    ink: "#e8e8ea",
    glow: "#9a9aa2",
    metalness: 0.4,
    roughness: 0.3,
    frost: 0.28,
  },
  generic: {
    bar: "#1d1d24",
    barText: "#d8b46a",
    trim: "#d8b46a",
    body: "#16151b",
    ink: "#d8d2c4",
    glow: "#d8b46a",
    metalness: 0.2,
    roughness: 0.4,
    frost: 0.28,
  },
};

export function styleFor(gt: GradeType): SlabStyle {
  return SLAB_STYLES[gt] ?? SLAB_STYLES.generic;
}
