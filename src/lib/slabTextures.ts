import { CanvasTexture, SRGBColorSpace } from "three";
import type { GradedCard, GradeType } from "./types";
import type { SlabStyle } from "./grades";

// procedural slab labels drawn to a 2d canvas, then wrapped as textures. this
// keeps the "proper graded slab" look (printed insert + barcode back) without
// shipping per-card label art. browser-only (uses document); slabs only ever
// mount inside the inspect modal.

type TextOpts = {
  font: string;
  color: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  spacing?: string;
  maxWidth?: number;
};

type SpacingCtx = CanvasRenderingContext2D & { letterSpacing?: string };

function hexA(hex: string, a: number): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function isDark(gt: GradeType): boolean {
  // cgc_black now prints as a white-bodied "black label" (see makeFrontLabel),
  // so only the genuinely dark inserts (pristine + sgc) report dark here.
  return gt === "cgc_pristine" || gt === "sgc";
}

// a stable numeric serial for the back barcode. real graded cards carry a numeric
// cert; manual items (comics) use a slug id, which would collapse to "00000000"
// and render a dead striped barcode, so hash the id into digits instead.
function serialSeed(card: GradedCard): string {
  const digits = card.cert.replace(/\D/g, "");
  if (digits.length >= 6) return digits;
  let h = 2166136261;
  const s = card.id || card.cert || "0";
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return String(h >>> 0).padStart(8, "0");
}

function text(ctx: CanvasRenderingContext2D, str: string, x: number, y: number, o: TextOpts) {
  ctx.font = o.font;
  ctx.fillStyle = o.color;
  ctx.textAlign = o.align ?? "left";
  ctx.textBaseline = o.baseline ?? "alphabetic";
  (ctx as SpacingCtx).letterSpacing = o.spacing ?? "0px";
  ctx.fillText(str, x, y, o.maxWidth);
  (ctx as SpacingCtx).letterSpacing = "0px";
}

// two-tone centered wordmark on the current origin: `head` in the base ink, `tail`
// in the holo foil gradient (matches the dom .holo-text). baseline middle; the px
// spacing is advanced manually so the two colours line up like one spaced word.
function drawWordmark(
  ctx: CanvasRenderingContext2D,
  head: string,
  tail: string,
  o: { font: string; base: string; spacing: number },
) {
  ctx.save();
  ctx.font = o.font;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  (ctx as SpacingCtx).letterSpacing = "0px";
  const chars = [...head, ...tail];
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + o.spacing * (chars.length - 1);
  let tailStart = -total / 2;
  for (let i = 0; i < head.length; i++) tailStart += widths[i] + o.spacing;
  let tailWidth = 0;
  for (let i = head.length; i < chars.length; i++) {
    tailWidth += widths[i] + (i < chars.length - 1 ? o.spacing : 0);
  }
  const grad = ctx.createLinearGradient(tailStart, 0, tailStart + tailWidth, 0);
  grad.addColorStop(0, "#67e8f9");
  grad.addColorStop(0.42, "#a78bfa");
  grad.addColorStop(0.72, "#f472b6");
  grad.addColorStop(1, "#fca5a5");
  let x = -total / 2;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillStyle = i < head.length ? o.base : grad;
    ctx.fillText(chars[i], x, 0);
    x += widths[i] + o.spacing;
  }
  ctx.restore();
}

function newCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  return [c, ctx];
}

function tex(canvas: HTMLCanvasElement): CanvasTexture {
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// the printed front insert: set + name + meta on the left, a boxed grade on
// the right, with a company-colored accent band.
export function makeFrontLabel(card: GradedCard, style: SlabStyle, gt: GradeType): CanvasTexture {
  const W = 1548;
  const H = 360;
  const [c, ctx] = newCanvas(W, H);
  // cgc_black ("black label", non-pristine) prints like a PSA insert - a black
  // frame on a WHITE body - so override the printed colours here for the 3D label
  // only. (its small DOM chip stays dark, so we override locally rather than in
  // SLAB_STYLES; cgc_pristine keeps the black-body + gold look.)
  const blackLabel = gt === "cgc_black";
  const dark = isDark(gt);
  const body = blackLabel ? "#f4f4f7" : style.body;
  const ink = blackLabel ? "#17171b" : style.ink;

  ctx.fillStyle = body;
  ctx.fillRect(0, 0, W, H);

  // faint horizontal striping for a paper/holo-foil feel.
  ctx.globalAlpha = dark ? 0.06 : 0.04;
  ctx.fillStyle = dark ? "#ffffff" : "#000000";
  for (let y = 30; y < H; y += 8) ctx.fillRect(0, y, W, 1);
  ctx.globalAlpha = 1;

  // company-colored border frame around the whole label (psa-style outline).
  // cgc_black's bar is already black, so this gives the black-frame/white-body
  // look. the CGC frames (blue + black) read a touch thicker, like the real slabs.
  const cgc = gt === "cgc_blue" || gt === "cgc_black";
  const bw = cgc ? 28 : 16;
  ctx.strokeStyle = style.bar;
  ctx.lineWidth = bw;
  ctx.strokeRect(bw / 2, bw / 2, W - bw, H - bw);

  const gradeBoxW = 372;
  // CGC blue prints the grade on the LEFT (matching the real slab); every other
  // company keeps it on the right.
  const gradeLeft = gt === "cgc_blue";
  const gradeX = gradeLeft ? 0 : W - gradeBoxW; // grade box left edge
  const sepX = gradeLeft ? gradeBoxW : W - gradeBoxW; // grade/text divider x
  // nudge the CGC grade inward off the (thicker) frame so the big number keeps
  // clear of the edge instead of crowding it.
  const edgeNudge = cgc ? 28 : 0;
  const cx = gradeX + gradeBoxW / 2 + (gradeLeft ? edgeNudge : -edgeNudge); // grade box center
  const textX = gradeLeft ? gradeBoxW + 44 : 48; // text column left edge
  const textRight = gradeLeft ? W - 44 : sepX - 42; // text column right edge
  const textMaxW = textRight - textX;

  // divider between the grade box and the text column.
  ctx.strokeStyle = blackLabel ? hexA(ink, 0.4) : hexA(style.trim, dark ? 0.8 : 0.55);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(sepX, 46);
  ctx.lineTo(sepX, H - 34);
  ctx.stroke();

  // text column (set / name / meta).
  text(ctx, card.set.toUpperCase(), textX, 96, {
    font: "600 33px Arial, sans-serif",
    color: hexA(ink, 0.82),
    spacing: "2px",
    maxWidth: textMaxW,
  });
  text(ctx, card.name.toUpperCase(), textX, 176, {
    font: "800 64px Arial, sans-serif",
    color: ink,
    spacing: "1px",
    maxWidth: textMaxW,
  });
  const meta = [
    card.category.toUpperCase(),
    card.number ? `#${card.number}` : "",
    card.subType.toUpperCase(),
  ]
    .filter(Boolean)
    .join("    ");
  text(ctx, meta, textX, 250, {
    font: "500 29px Arial, sans-serif",
    color: hexA(ink, 0.6),
    spacing: "1px",
    maxWidth: textMaxW,
  });

  // grade box (company / word / big number), centered in its column.
  const accent = gt === "psa" ? style.bar : gt === "cgc_pristine" ? style.trim : ink;
  text(ctx, card.company, cx, 94, {
    font: "800 42px Arial, sans-serif",
    color: gt === "psa" ? style.bar : ink,
    align: "center",
    spacing: "4px",
  });
  if (card.gradeWord)
    text(ctx, card.gradeWord, cx, 150, {
      font: "600 30px Arial, sans-serif",
      color: hexA(ink, 0.78),
      align: "center",
      spacing: "2px",
    });
  // sit the big number a fixed gap above the (variable-width) bottom frame, so
  // the thicker CGC border doesn't crowd it.
  text(ctx, card.gradeNumber || "-", cx, H - bw - 30, {
    font: "900 188px Arial, sans-serif",
    color: accent,
    align: "center",
    baseline: "alphabetic",
  });

  return tex(c);
}

// the back insert: company watermark, cert, a deterministic barcode, grade.
export function makeBackLabel(card: GradedCard, style: SlabStyle, gt: GradeType): CanvasTexture {
  const W = 1548;
  const H = 360;
  const [c, ctx] = newCanvas(W, H);
  const dark = isDark(gt);

  ctx.fillStyle = dark ? "#0d0d10" : "#efeadd";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = style.bar;
  ctx.fillRect(0, 0, W, 22);

  const ink = dark ? "#d9d3c4" : "#1a1712";

  text(ctx, card.company, 48, 104, {
    font: "800 56px Arial, sans-serif",
    color: hexA(ink, 0.9),
    spacing: "6px",
  });
  text(ctx, "CERTIFIED COLLECTIBLE", 48, 150, {
    font: "600 26px Arial, sans-serif",
    color: hexA(ink, 0.55),
    spacing: "4px",
  });
  text(ctx, card.gradeLabel, 48, 210, {
    font: "500 30px 'Courier New', monospace",
    color: hexA(ink, 0.7),
    spacing: "2px",
  });

  // deterministic barcode from a stable numeric serial.
  const seed = serialSeed(card);
  let x = 48;
  const top = 250;
  const bh = 78;
  ctx.fillStyle = hexA(ink, 0.85);
  for (let i = 0; x < W - 90; i++) {
    const d = Number(seed[i % seed.length]) + 1;
    const w = (d % 4) + 1;
    if (i % 2 === 0) ctx.fillRect(x, top, w * 2, bh);
    x += w * 2 + 3;
  }
  text(ctx, seed, 48, top + bh + 34, {
    font: "500 24px 'Courier New', monospace",
    color: hexA(ink, 0.6),
    spacing: "6px",
  });

  return tex(c);
}

// neutral "vault" back for the card itself (mixed games, so not a real game
// back): a light, pearly guilloche field with a small wordmark.
export function makeCardBack(style: SlabStyle): CanvasTexture {
  const W = 760;
  const H = 1064;
  const [c, ctx] = newCanvas(W, H);

  // a bright, pearly card-back so the reverse reads as light like the front
  // (not a near-black void). a neutral graphite ink carries the guilloche; the
  // company trim only tints the border.
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#e6e9f1");
  g.addColorStop(0.5, "#f3f4f9");
  g.addColorStop(1, "#dde0ea");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const inkRGB = "30, 33, 44";

  // concentric diamonds.
  ctx.strokeStyle = `rgba(${inkRGB}, 0.1)`;
  ctx.lineWidth = 2;
  for (let r = 40; r < 900; r += 34) {
    ctx.beginPath();
    ctx.moveTo(W / 2, H / 2 - r);
    ctx.lineTo(W / 2 + r * 0.7, H / 2);
    ctx.lineTo(W / 2, H / 2 + r);
    ctx.lineTo(W / 2 - r * 0.7, H / 2);
    ctx.closePath();
    ctx.stroke();
  }

  // company-tinted border.
  ctx.strokeStyle = hexA(style.trim, 0.55);
  ctx.lineWidth = 14;
  ctx.strokeRect(26, 26, W - 52, H - 52);

  ctx.save();
  ctx.translate(W / 2, H / 2);
  // "INVENTO" in the muted ink, "RY" in the holo foil gradient (the Ryan pun, on
  // the slab back too - matches the dom wordmark).
  drawWordmark(ctx, "INVENTO", "RY", {
    font: "800 70px Arial, sans-serif",
    base: `rgba(${inkRGB}, 0.5)`,
    spacing: 10,
  });
  ctx.restore();

  return tex(c);
}
