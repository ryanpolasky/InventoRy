// rerank.mjs
//
// re-derive cards.json's valueRank from current prices (collectr market_price +
// data/manual-items.json price) without changing anything else in the dataset.
// the gallery's "most valuable" sort reads this baked ordinal (no dollar figures
// ever ship to the browser), so run this after editing prices by hand:
//
//   npm run rerank
//
// safe to re-run: it only rewrites cards.json when an order actually changes.

import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CARDS = join(ROOT, "src", "data", "cards.json");
const MANUAL = join(ROOT, "data", "manual-items.json");
const COLLECTR = join(ROOT, "data", "collectr_collection.json");

const num = (v) => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const readArr = (p) => {
  try {
    const a = JSON.parse(readFileSync(p, "utf8"));
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
};

const cards = readArr(CARDS);
if (cards.length === 0) {
  console.error("! no src/data/cards.json - run `npm run prepare:cards` first.");
  process.exit(1);
}

// price lookup: collectr by owned-product id, manual by id (manual wins on clash).
const priceById = new Map();
for (const c of readArr(COLLECTR)) {
  priceById.set(String(c.user_owned_product_id ?? ""), num(c.market_price));
}
for (const m of readArr(MANUAL)) priceById.set(String(m.id ?? ""), num(m.price));
const priceOf = (c) => priceById.get(String(c.id)) ?? 0;

// price desc; keep current order for ties so only genuinely mis-ranked rows move.
const before = new Map(cards.map((c) => [c.id, c.valueRank]));
[...cards]
  .sort((a, b) => priceOf(b) - priceOf(a) || (before.get(a.id) ?? 0) - (before.get(b.id) ?? 0))
  .forEach((c, i) => {
    c.valueRank = i;
  });

const moved = cards
  .filter((c) => before.get(c.id) !== c.valueRank)
  .sort((a, b) => a.valueRank - b.valueRank);

if (moved.length === 0) {
  console.log(`ranks already current (${cards.length} items) - nothing to do.`);
  process.exit(0);
}

writeFileSync(CARDS, JSON.stringify(cards, null, 2), "utf8");
console.log(`re-ranked ${cards.length} items - ${moved.length} moved:`);
for (const c of moved.slice(0, 12)) {
  console.log(`  ${before.get(c.id)} -> ${c.valueRank}  ${c.name} ($${priceOf(c)})`);
}
if (moved.length > 12) console.log(`  ...and ${moved.length - 12} more`);
