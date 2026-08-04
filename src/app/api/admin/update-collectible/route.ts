import { writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { adminSecret, passwordOk } from "@/lib/adminAuth";
import { setHoloOverrideType } from "@/lib/holoBoundsStore";

// node runtime (rewrites the dataset on disk), never cached. stripped from the
// static export like the other /api/admin handlers. images are replaced through
// the existing /api/admin/upload route; this endpoint only edits the metadata
// (and the value-rank, when a price changes).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CARDS_PATH = path.join(process.cwd(), "src", "data", "cards.json");
const MANUAL_PATH = path.join(process.cwd(), "data", "manual-items.json");
const COLLECTR_PATH = path.join(process.cwd(), "data", "collectr_collection.json");

const GRADE_TYPES = new Set(["psa", "cgc_blue", "cgc_black", "cgc_pristine", "bgs", "sgc", "generic"]);

// language -> badge code. mirrors LANG_CODE in scripts/prepare-collection.mjs +
// /api/admin/add-collectible.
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

const str = (v: unknown): string => String(v ?? "").trim();

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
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

// surgically set a collectr row's market_price by anchoring on its owned-product
// id, so only that one value changes (the export is 80k+ lines; a full re-stringify
// would churn the whole file). mirrors scripts/_set-prices.mjs.
async function patchCollectrPrice(id: string, price: number): Promise<void> {
  let text = await readFile(COLLECTR_PATH, "utf8");
  const ai = text.indexOf(`"user_owned_product_id": "${id}"`);
  if (ai === -1) return;
  const key = `"market_price": "`;
  const ks = text.indexOf(key, ai);
  if (ks === -1) return;
  const vs = ks + key.length;
  const ve = text.indexOf(`"`, vs);
  if (ve === -1) return;
  text = text.slice(0, vs) + price.toFixed(4) + text.slice(ve);
  await writeFile(COLLECTR_PATH, text, "utf8");
}

export async function POST(req: Request): Promise<Response> {
  const secret = adminSecret();
  if (!secret) {
    return json({ error: "Disabled - ADMIN_PASSWORD is not set on the server." }, 503);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Expected JSON." }, 400);
  }

  if (!passwordOk(String(body.password ?? ""), secret)) {
    return json({ error: "Wrong password." }, 401);
  }

  const id = str(body.id);
  if (!id) return json({ error: "id is required." }, 400);

  let cards: CardRow[];
  try {
    cards = await readJsonArray<CardRow>(CARDS_PATH);
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
  const card = cards.find((c) => String(c.id) === id);
  if (!card) return json({ error: `No item with id "${id}".` }, 404);

  const name = str(body.name);
  if (!name) return json({ error: "Name is required." }, 400);
  if (name.length > 120) return json({ error: "Name is too long." }, 400);

  const rawType = str(body.itemType);
  const itemType =
    rawType === "card" ? "card" : rawType === "comic" ? "comic" : (card.itemType as string) || "comic";
  const company = (str(body.company) || "CGC").toUpperCase();
  const gradeNumber = str(body.gradeNumber);
  const gradeWord = str(body.gradeWord);
  const language = str(body.language) || "English";
  const series = str(body.series);
  const number = str(body.number);
  const rarity = str(body.rarity);
  const subType = str(body.subType);
  const franchise = str(body.franchise) || (itemType === "comic" ? "Comics" : "Other");
  const category = str(body.category) || franchise;
  const cert = str(body.cert) || id;

  // explicit gradeType wins; else derive from company (+ grade) like add-collectible.
  let gradeType = str(body.gradeType);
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
    str(body.gradeLabel) || (gradeNumber ? `${company} ${gradeNumber}` : company);

  // foil layout chosen in the editor (cards only). blank => use the heuristic.
  const holoType = str(body.holoType);

  // price is optional: present => update it; absent/blank => keep what's on file.
  const priceProvided =
    body.price !== undefined && body.price !== null && str(body.price) !== "";
  const price = priceProvided
    ? Math.max(0, num(str(body.price).replace(/[^0-9.]/g, "")))
    : null;

  // ---- apply text fields to the baked cards.json row -----------------------
  Object.assign(card, {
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
    company,
    gradeNumber,
    gradeWord,
    gradeLabel,
    gradeType,
    cert,
  });

  // ---- price source + rank map --------------------------------------------
  let manual: ManualItem[];
  let collectr: Record<string, unknown>[];
  try {
    manual = await readJsonArray<ManualItem>(MANUAL_PATH);
    collectr = await readJsonArray<Record<string, unknown>>(COLLECTR_PATH);
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
  const manualItem = manual.find((m) => String(m.id ?? "") === id);

  const priceById = new Map<string, number>();
  const collectrIds = new Set<string>();
  for (const c of collectr) {
    const cid = String(c.user_owned_product_id ?? "");
    collectrIds.add(cid);
    priceById.set(cid, num(c.market_price));
  }
  for (const m of manual) priceById.set(String(m.id ?? ""), num(m.price));

  let writeManual = false;
  let collectrPrice: number | null = null;
  let source = manualItem ? "manual" : collectrIds.has(id) ? "collectr" : "adopted";

  if (manualItem) {
    // keep the manual source in sync so a future re-prep reproduces this item.
    manualItem.name = name;
    if (series) manualItem.series = series;
    else delete manualItem.series;
    if (number) manualItem.number = number;
    else delete manualItem.number;
    manualItem.franchise = franchise;
    if (category !== franchise) manualItem.category = category;
    else delete manualItem.category;
    manualItem.itemType = itemType;
    manualItem.company = company;
    if (gradeNumber) manualItem.gradeNumber = gradeNumber;
    else delete manualItem.gradeNumber;
    if (gradeWord) manualItem.gradeWord = gradeWord;
    else delete manualItem.gradeWord;
    manualItem.gradeType = gradeType;
    manualItem.language = language;
    if (rarity) manualItem.rarity = rarity;
    else delete manualItem.rarity;
    if (subType) manualItem.subType = subType;
    else delete manualItem.subType;
    manualItem.cert = cert;
    if (priceProvided) {
      if (price && price > 0) manualItem.price = price;
      else delete manualItem.price;
      priceById.set(id, price ?? 0);
    }
    writeManual = true;
  } else if (collectrIds.has(id)) {
    if (priceProvided) {
      // collectr item: persist the price back to the export (surgical write).
      collectrPrice = price ?? 0;
      priceById.set(id, price ?? 0);
    }
  } else {
    // orphan: baked into cards.json but present in NO source file, so it has no
    // price and sinks to the bottom of the value sort. writing a price used to
    // be dropped on the floor here (patchCollectrPrice can't find the id).
    // adopt it into manual-items.json instead - that makes the price stick, and
    // stops the next `npm run prepare:cards` from deleting the item outright.
    const adopted: ManualItem = { id, name };
    if (series) adopted.series = series;
    if (number) adopted.number = number;
    adopted.franchise = franchise;
    if (category !== franchise) adopted.category = category;
    adopted.itemType = itemType;
    adopted.company = company;
    if (gradeNumber) adopted.gradeNumber = gradeNumber;
    if (gradeWord) adopted.gradeWord = gradeWord;
    if (gradeLabel !== (gradeNumber ? `${company} ${gradeNumber}` : company)) {
      adopted.gradeLabel = gradeLabel;
    }
    adopted.gradeType = gradeType;
    adopted.language = language;
    if (priceProvided && price && price > 0) adopted.price = price;
    if (rarity) adopted.rarity = rarity;
    if (subType) adopted.subType = subType;
    adopted.image = str(card.image);
    const backPath = str(card.imageBack);
    if (backPath) adopted.back = backPath;
    adopted.cert = cert;
    manual.push(adopted);
    writeManual = true;
    source = "adopted";
    if (priceProvided) priceById.set(id, price ?? 0);
  }

  // ---- re-rank everything by price (ties keep their order) -----------------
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

  // ---- write ---------------------------------------------------------------
  try {
    await writeFile(CARDS_PATH, JSON.stringify(cards, null, 2), "utf8");
    if (writeManual) {
      await writeFile(MANUAL_PATH, JSON.stringify(manual, null, 2) + "\n", "utf8");
    }
    if (collectrPrice !== null) await patchCollectrPrice(id, collectrPrice);
    // cards only: persist the chosen foil layout (clears it for comics).
    await setHoloOverrideType(id, itemType === "card" ? holoType : "");
  } catch (err) {
    return json({ error: `Failed to write dataset: ${(err as Error).message}` }, 500);
  }

  return json({
    ok: true,
    id,
    name,
    itemType,
    gradeLabel,
    langCode: langCodeFor(language),
    source,
  });
}
