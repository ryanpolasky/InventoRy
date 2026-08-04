// repair-manual.mjs
//
// adopt "orphan" rows back into data/manual-items.json.
//
// an orphan is a row baked into src/data/cards.json whose id appears in NEITHER
// price source (the collectr export or manual-items.json). they happen when the
// manual file loses entries that cards.json kept - the admin routes used to
// rewrite it from a failed read, which silently truncated it.
//
// two things go wrong for an orphan:
//   1. no price -> it ranks as $0 and sinks to the bottom of "most valuable".
//   2. `npm run prepare:cards` rebuilds cards.json from the sources only, so the
//      item would disappear entirely on the next re-prep.
//
// this rebuilds a source entry from the baked row (the reverse of loadManual()
// in prepare-collection.mjs). the one thing it cannot recover is the price -
// that only ever lived in the manual file - so adopted items are listed at the
// end for you to fill in via /admin (saving there re-ranks automatically).
//
//   node scripts/repair-manual.mjs --dry   # preview, write nothing
//   node scripts/repair-manual.mjs         # adopt
//
// safe to re-run: existing manual entries are never touched.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CARDS = join(ROOT, "src", "data", "cards.json");
const MANUAL = join(ROOT, "data", "manual-items.json");
const COLLECTR = join(ROOT, "data", "collectr_collection.json");

const DRY = process.argv.includes("--dry");

const str = (v) => String(v ?? "").trim();
const num = (v) => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

// unlike the callers this script replaces, a malformed file is fatal - we are
// about to rewrite it, and starting from [] would destroy what is still there.
function readArr(p, { optional = false } = {}) {
  if (!existsSync(p)) {
    if (optional) return [];
    console.error(`! missing ${p}`);
    process.exit(1);
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(p, "utf8"));
  } catch (err) {
    console.error(`! ${p} is not valid JSON: ${err.message}`);
    process.exit(1);
  }
  if (!Array.isArray(parsed)) {
    console.error(`! ${p} is not a JSON array.`);
    process.exit(1);
  }
  return parsed;
}

const cards = readArr(CARDS);
const manual = readArr(MANUAL, { optional: true });
const collectr = readArr(COLLECTR, { optional: true });

const known = new Set([
  ...collectr.map((c) => str(c.user_owned_product_id)),
  ...manual.map((m) => str(m.id)),
]);
const orphans = cards.filter((c) => !known.has(str(c.id)));

// reverse of loadManual(): keep only what the baker needs, omitting empties so
// the file stays readable and round-trips to the same baked row.
function toManualItem(c) {
  const id = str(c.id);
  const company = str(c.company) || "CGC";
  const gradeNumber = str(c.gradeNumber);
  const franchise = str(c.franchise) || (c.itemType === "comic" ? "Comics" : "Other");
  const category = str(c.category);
  const item = { id, name: str(c.name) };
  if (str(c.set)) item.series = str(c.set);
  if (str(c.number)) item.number = str(c.number);
  item.franchise = franchise;
  if (category && category !== franchise) item.category = category;
  item.itemType = c.itemType === "card" ? "card" : "comic";
  item.company = company;
  if (gradeNumber) item.gradeNumber = gradeNumber;
  if (str(c.gradeWord)) item.gradeWord = str(c.gradeWord);
  // only when it isn't the default the baker would derive anyway.
  const defaultLabel = gradeNumber ? `${company} ${gradeNumber}` : company;
  if (str(c.gradeLabel) && str(c.gradeLabel) !== defaultLabel) item.gradeLabel = str(c.gradeLabel);
  if (str(c.gradeType)) item.gradeType = str(c.gradeType);
  item.language = str(c.language) || "English";
  if (str(c.rarity)) item.rarity = str(c.rarity);
  if (str(c.subType)) item.subType = str(c.subType);
  // local paths are used as-is by the baker; a remote url is re-downloaded.
  item.image = str(c.image) || str(c.imageRemote);
  const back = str(c.imageBack) || str(c.imageBackRemote);
  if (back) item.back = back;
  if (str(c.cert)) item.cert = str(c.cert);
  // price is unrecoverable from the baked row - cards.json never carries one.
  return item;
}

if (orphans.length === 0) {
  console.log(`no orphans - all ${cards.length} baked rows have a price source.`);
} else {
  const adopted = orphans.map(toManualItem);
  console.log(`${orphans.length} orphan(s) to adopt into data/manual-items.json:`);
  for (const a of adopted) {
    console.log(`  ${a.id.padEnd(30)} ${a.name}`);
  }
  if (DRY) {
    console.log("\n--dry: nothing written.");
  } else {
    writeFileSync(MANUAL, JSON.stringify([...manual, ...adopted], null, 2) + "\n", "utf8");
    console.log(`\nwrote ${manual.length + adopted.length} entries to data/manual-items.json.`);
  }
}

// whatever happens above, report what still has no price: those rank as $0.
const finalManual = DRY ? [...manual, ...orphans.map(toManualItem)] : readArr(MANUAL, { optional: true });
const unpriced = finalManual.filter((m) => num(m.price) <= 0);
if (unpriced.length) {
  console.log(`\n${unpriced.length} item(s) have no price and will rank last:`);
  for (const m of unpriced) console.log(`  ${str(m.id).padEnd(30)} ${str(m.name)}`);
  console.log("\nset them in /admin (each save re-ranks), or edit data/manual-items.json");
  console.log("then run `npm run rerank`.");
}
