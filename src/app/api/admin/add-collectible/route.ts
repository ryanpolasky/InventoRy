import { writeFile, readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { adminSecret, passwordOk } from "@/lib/adminAuth";
import { setHoloOverrideType } from "@/lib/holoBoundsStore";

// node runtime (writes images + rewrites the dataset on disk), never cached.
// like the other /api/admin handlers this is stripped from the static export.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CARDS_PATH = path.join(process.cwd(), "src", "data", "cards.json");
const MANUAL_PATH = path.join(process.cwd(), "data", "manual-items.json");
const COLLECTR_PATH = path.join(process.cwd(), "data", "collectr_collection.json");
const PUBLIC_DIR = path.join(process.cwd(), "public");

const MAX_BYTES = 15 * 1024 * 1024; // 15 MB
const GRADE_TYPES = new Set(["psa", "cgc_blue", "cgc_black", "cgc_pristine", "bgs", "sgc", "generic"]);

// language -> badge code. mirrors LANG_CODE in scripts/prepare-collection.mjs so
// an item added here matches exactly what a later `npm run prepare:cards` bakes.
const LANG_CODE: Record<string, string> = {
  English: "EN",
  Japanese: "JP",
  Korean: "KR",
  Chinese: "CN",
  German: "DE",
  French: "FR",
  Italian: "IT",
  Spanish: "ES",
};
function langCodeFor(language: string): string {
  return LANG_CODE[language] || language.slice(0, 2).toUpperCase();
}

// matches num() in scripts/prepare-collection.mjs (non-finite -> 0).
function num(v: unknown): number {
  const n = Number.parseFloat(String(v));
  return Number.isFinite(n) ? n : 0;
}

type CardRow = Record<string, unknown> & { id: string; valueRank?: number };
type ManualItem = Record<string, unknown> & { id?: string };

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// magic-byte sniff so a non-image can't be written under a .webp path (matches
// /api/admin/upload - browsers + three decode by content, not extension).
function looksLikeImage(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  const ascii = (start: number, end: number) => buf.toString("ascii", start, end);
  if (buf[0] === 0x89 && ascii(1, 4) === "PNG") return true; // png
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true; // jpeg
  if (ascii(0, 3) === "GIF") return true; // gif
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return true; // webp
  if (ascii(4, 8) === "ftyp") return true; // avif / heif
  return false;
}

// lowercase, ascii, hyphenated - guarantees the id is safe as a filename and url.
function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function uniqueId(base: string, taken: Set<string>): string {
  const root = base || "item";
  if (!taken.has(root)) return root;
  let n = 2;
  while (taken.has(`${root}-${n}`)) n++;
  return `${root}-${n}`;
}

// a missing file is fine (start empty); anything else is NOT. these files get
// fully rewritten below, so swallowing a read error would silently truncate the
// source of truth - that's how manual items lose their price and fall to the
// bottom of the value sort. fail the request instead.
async function readJsonArray<T>(p: string): Promise<T[]> {
  let text: string;
  try {
    text = await readFile(p, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error(`Could not read ${path.basename(p)}: ${(err as Error).message}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`${path.basename(p)} is not valid JSON: ${(err as Error).message}`);
  }
  if (!Array.isArray(parsed)) throw new Error(`${path.basename(p)} is not a JSON array.`);
  return parsed as T[];
}

// compress to webp (q82) like the rest of the pipeline, then write under public/.
// falls back to the raw bytes if sharp can't decode the upload.
async function saveImage(raw: Buffer, rel: string): Promise<void> {
  let out = raw;
  try {
    out = await sharp(raw).webp({ quality: 82, effort: 5 }).toBuffer();
  } catch {
    out = raw;
  }
  const dest = path.join(PUBLIC_DIR, rel.replace(/^\//, ""));
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, out);
}

async function readImageField(value: FormDataEntryValue | null, label: string): Promise<
  { buf: Buffer } | { error: string; status: number }
> {
  if (!(value instanceof File) || value.size === 0) {
    return { error: `A ${label} image is required.`, status: 400 };
  }
  if (value.size > MAX_BYTES) {
    return { error: `${label} image too large (max ${MAX_BYTES / (1024 * 1024)} MB).`, status: 413 };
  }
  const buf = Buffer.from(await value.arrayBuffer());
  if (!looksLikeImage(buf)) {
    return { error: `That ${label} file doesn't look like an image.`, status: 415 };
  }
  return { buf };
}

export async function POST(req: Request): Promise<Response> {
  const secret = adminSecret();
  if (!secret) {
    return json({ error: "Disabled - ADMIN_PASSWORD is not set on the server." }, 503);
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "Expected multipart/form-data." }, 400);
  }

  if (!passwordOk(String(form.get("password") ?? ""), secret)) {
    return json({ error: "Wrong password." }, 401);
  }

  // ---- text fields -------------------------------------------------------
  const name = String(form.get("name") ?? "").trim();
  if (!name) return json({ error: "Name is required." }, 400);
  if (name.length > 120) return json({ error: "Name is too long." }, 400);

  const itemType = String(form.get("itemType") ?? "comic") === "card" ? "card" : "comic";
  const company = (String(form.get("company") ?? "").trim() || "CGC").toUpperCase();
  const gradeNumber = String(form.get("gradeNumber") ?? "").trim();
  const gradeWord = String(form.get("gradeWord") ?? "").trim();
  const language = String(form.get("language") ?? "English").trim() || "English";
  const series = String(form.get("series") ?? "").trim();
  const number = String(form.get("number") ?? "").trim();
  const rarity = String(form.get("rarity") ?? "").trim();
  const subType = String(form.get("subType") ?? "").trim();
  const certIn = String(form.get("cert") ?? "").trim();
  // tolerate "$49.70", "1,200", "20 usd", etc. - keep only digits + dot.
  const priceNum = Number.parseFloat(String(form.get("price") ?? "").replace(/[^0-9.]/g, ""));
  const price = Number.isFinite(priceNum) && priceNum > 0 ? priceNum : 0;

  const franchise = String(form.get("franchise") ?? "").trim() || (itemType === "comic" ? "Comics" : "Other");
  const category = String(form.get("category") ?? "").trim() || franchise;

  // explicit gradeType wins; otherwise derive from company (+ grade), mirroring
  // deriveGrade() in scripts/prepare-collection.mjs.
  let gradeType = String(form.get("gradeType") ?? "").trim();
  if (!GRADE_TYPES.has(gradeType)) {
    if (company === "PSA") gradeType = "psa";
    // a 10 does NOT imply pristine - only the PRISTINE word does. plain CGC -> blue;
    // a non-pristine black label must be chosen explicitly (cgc_black).
    else if (company === "CGC") gradeType = /pristine/i.test(gradeWord) ? "cgc_pristine" : "cgc_blue";
    else if (company === "BGS") gradeType = "bgs";
    else if (company === "SGC") gradeType = "sgc";
    else gradeType = itemType === "comic" ? "cgc_blue" : "generic";
  }

  const gradeLabel =
    String(form.get("gradeLabel") ?? "").trim() ||
    (gradeNumber ? `${company} ${gradeNumber}` : company);

  // foil layout chosen in the editor (cards only). blank => use the heuristic.
  const holoType = String(form.get("holoType") ?? "").trim();

  // ---- images ------------------------------------------------------------
  const front = await readImageField(form.get("front"), "front");
  if ("error" in front) return json({ error: front.error }, front.status);

  let backBuf: Buffer | null = null;
  const backField = form.get("back");
  if (backField instanceof File && backField.size > 0) {
    const back = await readImageField(backField, "back");
    if ("error" in back) return json({ error: back.error }, back.status);
    backBuf = back.buf;
  }

  // ---- id + paths --------------------------------------------------------
  let cards: CardRow[];
  let manual: ManualItem[];
  let collectrRaw: Record<string, unknown>[];
  try {
    cards = await readJsonArray<CardRow>(CARDS_PATH);
    manual = await readJsonArray<ManualItem>(MANUAL_PATH);
    collectrRaw = await readJsonArray<Record<string, unknown>>(COLLECTR_PATH);
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
  const taken = new Set<string>(
    [...cards.map((c) => String(c.id)), ...manual.map((m) => String(m.id ?? ""))].filter(Boolean),
  );
  const idIn = slugify(String(form.get("id") ?? ""));
  const id = uniqueId(idIn || slugify(`${name}${number ? `-${number}` : ""}`), taken);

  const dir = itemType === "comic" ? "comics" : "cards";
  const image = `/${dir}/${id}.webp`;
  const imageBack = backBuf ? `/${dir}/${id}-back.webp` : "";
  const cert = certIn || id;

  // ---- write everything --------------------------------------------------
  try {
    await saveImage(front.buf, image);
    if (backBuf) await saveImage(backBuf, imageBack);
  } catch (err) {
    return json({ error: `Failed to save image: ${(err as Error).message}` }, 500);
  }

  // (1) persistent source row, shaped like data/manual-items.json so a later
  // `npm run prepare:cards` reproduces this exact card. omit empty optionals.
  const manualItem: ManualItem = { id, name };
  if (series) manualItem.series = series;
  if (number) manualItem.number = number;
  manualItem.franchise = franchise;
  if (category !== franchise) manualItem.category = category;
  manualItem.itemType = itemType;
  manualItem.company = company;
  if (gradeNumber) manualItem.gradeNumber = gradeNumber;
  if (gradeWord) manualItem.gradeWord = gradeWord;
  manualItem.gradeType = gradeType;
  manualItem.language = language;
  if (price) manualItem.price = price;
  if (rarity) manualItem.rarity = rarity;
  if (subType) manualItem.subType = subType;
  manualItem.image = image;
  if (imageBack) manualItem.back = imageBack;
  manualItem.cert = cert;

  // (2) baked row appended to cards.json for instant visibility (after reload).
  const cardRow: CardRow = {
    id,
    productId: id,
    name,
    set: series,
    category,
    franchise,
    number,
    rarity,
    subType,
    language,
    langCode: langCodeFor(language),
    itemType,
    gradeId: "manual",
    company,
    gradeNumber,
    gradeWord,
    gradeLabel,
    gradeType,
    gradeConfirmed: true,
    cert,
    image,
    imageRemote: "",
    imageBack,
    imageBackRemote: "",
    valueRank: cards.length, // placeholder (sorts last among ties); re-derived below.
  };

  try {
    manual.push(manualItem);
    cards.push(cardRow);
    // re-derive valueRank for the whole set from source prices (collectr
    // market_price + manual price), exactly like prepare-collection.mjs and
    // scripts/rerank.mjs. a full re-rank (not an incremental insert) keeps the
    // order correct even if prices were edited in manual-items.json since the
    // last bake. ties keep their existing order.
    const priceById = new Map<string, number>();
    for (const c of collectrRaw) {
      priceById.set(String(c.user_owned_product_id ?? ""), num(c.market_price));
    }
    for (const m of manual) priceById.set(String(m.id ?? ""), num(m.price));
    const prevRank = new Map(
      cards.map((c) => [c.id, typeof c.valueRank === "number" ? c.valueRank : 0]),
    );
    [...cards]
      .sort(
        (a, b) =>
          (priceById.get(String(b.id)) ?? 0) - (priceById.get(String(a.id)) ?? 0) ||
          (prevRank.get(a.id) ?? 0) - (prevRank.get(b.id) ?? 0),
      )
      .forEach((c, i) => {
        c.valueRank = i;
      });
    await writeFile(MANUAL_PATH, JSON.stringify(manual, null, 2) + "\n", "utf8");
    // match prepare-collection's formatting (2-space, no trailing newline).
    await writeFile(CARDS_PATH, JSON.stringify(cards, null, 2), "utf8");
  } catch (err) {
    return json({ error: `Failed to write dataset: ${(err as Error).message}` }, 500);
  }

  // (3) holo override (cards only): mark the foil layout. non-fatal - the card is
  // already saved, so a holo-bounds write hiccup can be fixed in /admin/holo.
  try {
    await setHoloOverrideType(id, itemType === "card" ? holoType : "");
  } catch {
    // ignore
  }

  return json({ ok: true, id, name, itemType, gradeLabel, image, imageBack });
}
