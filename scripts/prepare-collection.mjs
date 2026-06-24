// prepare-collection.mjs
//
// turns a raw collectr export (data/collectr_collection.json) into the clean,
// graded-only dataset the site renders (src/data/cards.json), and downloads
// each card image into public/cards/<id>.webp so both the dom gallery and the
// webgl slab texture are same-origin (no cors / hotlink surprises).
//
// usage:
//   node scripts/prepare-collection.mjs              # regenerate + download art
//   node scripts/prepare-collection.mjs --no-download # regenerate json only
//
// re-run this whenever you drop a fresh export into data/.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { toWebp } from "./image-optim.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const RAW = join(ROOT, "data", "collectr_collection.json");
// optional, user-maintained: graded items collectr can't export (e.g. comic
// books). array of objects; see data/manual-items.example.json for the shape.
const MANUAL = join(ROOT, "data", "manual-items.json");
const OUT_JSON = join(ROOT, "src", "data", "cards.json");
const IMG_DIR = join(ROOT, "public", "cards");

// ----------------------------------------------------------------------------
// franchise: collectr's catalog_category_name -> a clean label for the filter.
// unknown categories fall through to their raw name, or "Other".
// ----------------------------------------------------------------------------
const FRANCHISE = {
  Pokemon: "Pok\u00e9mon",
  YuGiOh: "Yu-Gi-Oh!",
  "One Piece": "One Piece",
  "Dragon Ball Super": "Dragon Ball",
  "Dragon Ball Super Fusion World": "Dragon Ball",
  Lorcana: "Lorcana",
  Riftbound: "Riftbound",
  Marvel: "Marvel",
};
function franchiseOf(category) {
  const c = String(category || "").trim();
  return FRANCHISE[c] || c || "Other";
}

// ----------------------------------------------------------------------------
// per-card overrides, keyed by owned-product id (== the Cert shown in the modal).
// collectr can't distinguish languages and only ships the ENGLISH scan, so this
// is where you fix the oddballs:
//   language - overrides the sniffed/default language (drives badge + filter)
//   image    - swaps the art. easiest is to drop a scan in public/ and point to
//              it ("/overrides/charmeleon-de.webp"); a remote url also works.
// e.g.  "123456": { language: "German", image: "/overrides/charmeleon-de.webp" }
// ----------------------------------------------------------------------------
const OVERRIDES = {
  // "123456": { language: "German", image: "/overrides/charmeleon-de.webp" },
};
const LANG_TAGS = {
  JP: "Japanese", JPN: "Japanese", JAPANESE: "Japanese",
  KR: "Korean", KOR: "Korean", KOREAN: "Korean",
  CN: "Chinese", CHINESE: "Chinese",
  DE: "German", GERMAN: "German",
  FR: "French", FRENCH: "French",
  IT: "Italian", ITALIAN: "Italian",
  ES: "Spanish", SPANISH: "Spanish",
};
const LANG_CODE = {
  English: "EN", Japanese: "JP", Korean: "KR", Chinese: "CN",
  German: "DE", French: "FR", Italian: "IT", Spanish: "ES",
};
function langCodeFor(language) {
  return LANG_CODE[language] || String(language).slice(0, 2).toUpperCase();
}
// strip a trailing language tag like " (JP)" off a name. returns the cleaned
// name + detected language (null when the trailing tag isn't a language).
function splitLangTag(name) {
  const m = String(name).match(/^(.*?)\s*\(([A-Za-z]{2,9})\)\s*$/);
  if (m) {
    const tag = m[2].toUpperCase();
    if (LANG_TAGS[tag]) return { name: m[1].trim(), language: LANG_TAGS[tag] };
  }
  return { name: String(name).trim(), language: null };
}
function languageFor(id, rawName) {
  const split = splitLangTag(rawName);
  const language = OVERRIDES[id]?.language || split.language || "English";
  return { name: split.name, language };
}

// pick the art for a collectr card: a per-card image override wins (served as-is
// when it's a local public path, or cached under a distinct name when it's a
// url so it never collides with collectr's english scan), else collectr's scan.
function resolveImage(id, collectrUrl) {
  const ov = OVERRIDES[id]?.image;
  if (typeof ov === "string" && ov) {
    const local = ov.startsWith("/") && !ov.startsWith("//");
    if (local) return { image: ov, imageRemote: "" };
    return { image: `/cards/${id}-ov.webp`, imageRemote: ov };
  }
  return { image: `/cards/${id}.webp`, imageRemote: String(collectrUrl || "") };
}

// collectr's sentinel grade_id for raw / ungraded cards. these are excluded.
const UNGRADED_GRADE_ID = "52";

// ----------------------------------------------------------------------------
// grade_id -> grade mapping.
//
// collectr's grade_id is an arbitrary internal key (NOT the grade number), so
// this table is the source of truth. rows below were confirmed by Ryan against
// known cards (Squirtle = id 12 = PSA 10, Gardevoir ex = id 11 = PSA 9, etc.).
// the remaining `null` rows are grade_ids still awaiting confirmation and
// render as a neutral "GRADED" slab.
//
// each row: { company, grade, type?, word? }
//   company: PSA | CGC | BGS | SGC        (drives slab styling)
//   type:    optional GradeType override   (e.g. force "cgc_black")
//   word:    optional condition word       (e.g. "PRISTINE")
// re-run this script after editing.
// ----------------------------------------------------------------------------
const GRADE_MAP = {
  // PSA
  "12": { company: "PSA", grade: "10" }, // 29 cards (Squirtle Shadowless)
  "11": { company: "PSA", grade: "9" }, //  52 cards (Gardevoir ex Delta)
  "9": { company: "PSA", grade: "8" }, //   16 cards (Beedrill Base 1st Ed)
  "8": { company: "PSA", grade: "7" }, //    5 cards (Ho-oh Legend JP, Drowzee, Totodile, Slowbro)
  "7": { company: "PSA", grade: "6" }, //    3 cards (Slifer, Dragonite promo, Fantastic Four)
  "6": { company: "PSA", grade: "5" }, //    2 cards (Ho-oh Neo Revelation)
  "4": { company: "PSA", grade: "3" }, //    1 card  (Farfetch'd Base Shadowless)
  "1": { company: "PSA", grade: "1" }, //    1 card  (Charizard Base Unlimited)
  // CGC black-label slabs
  "53": { company: "CGC", grade: "10", type: "cgc_pristine", word: "PRISTINE" }, // Skyla
  "51": { company: "CGC", grade: "10", type: "cgc_black", word: "GEM MINT" }, // Fuecoco
  "49": { company: "CGC", grade: "9", type: "cgc_black", word: "MINT" }, // Articuno (22), Oddish
  "48": { company: "CGC", grade: "8.5", type: "cgc_black", word: "NM-MT+" }, // Cyndaquil, Poke Ball
  // Ho-oh (JP) Incandescent Arcana uses a niche grader we don't style; Ryan
  // asked to approximate it as a CGC 8.5 black-label.
  "10": { company: "CGC", grade: "8.5", type: "cgc_black", word: "NM-MT+" },
  // BGS
  "18": { company: "BGS", grade: "3.5" }, // 1 card (Porygon Team Rocket 1st Ed)
};

// psa condition words by grade number.
const PSA_WORDS = {
  "10": "GEM MT",
  "9": "MINT",
  "8": "NM-MT",
  "7": "NM",
  "6": "EX-MT",
  "5": "EX",
  "4": "VG-EX",
  "3": "VG",
  "2": "GOOD",
  "1.5": "FR",
  "1": "PR",
};

// cgc condition words.
const CGC_WORDS = {
  "10": "GEM MINT",
  "9.5": "GEM MINT",
  "9": "MINT",
  "8.5": "NM-MT+",
  "8": "NM-MT",
};

// derive everything the ui needs about a grade from its grade_id.
function deriveGrade(gradeId) {
  const m = GRADE_MAP[gradeId];
  if (!m) {
    return {
      company: "GRADED",
      gradeNumber: "",
      gradeWord: "",
      gradeLabel: "GRADED",
      gradeType: "generic",
      confirmed: false,
    };
  }
  const { company, grade } = m;
  // explicit overrides win; otherwise fall back to per-company defaults.
  // condition word first, so the CGC auto-type can tell PRISTINE from a plain 10
  // (a 10 does NOT imply pristine - pristine is its own thing).
  let gradeWord = m.word ?? "";
  if (!m.word) {
    if (company === "PSA") gradeWord = PSA_WORDS[grade] ?? "";
    else if (company === "CGC") gradeWord = CGC_WORDS[grade] ?? "";
  }
  let gradeType = m.type ?? "generic";
  if (!m.type) {
    if (company === "PSA") gradeType = "psa";
    else if (company === "CGC") gradeType = /pristine/i.test(gradeWord) ? "cgc_pristine" : "cgc_blue";
    else if (company === "BGS") gradeType = "bgs";
    else if (company === "SGC") gradeType = "sgc";
  }
  return {
    company,
    gradeNumber: grade,
    gradeWord,
    gradeLabel: `${company} ${grade}`,
    gradeType,
    confirmed: true,
  };
}

function num(v) {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function clean(raw) {
  const graded = raw.filter(
    (c) => c.is_card && String(c.grade_id) !== UNGRADED_GRADE_ID,
  );

  const cards = graded.map((c) => {
    const g = deriveGrade(String(c.grade_id));
    const id = String(c.user_owned_product_id);
    const { name, language } = languageFor(id, c.product_name);
    const { image, imageRemote } = resolveImage(id, c.image_url);
    return {
      id,
      productId: String(c.product_id),
      name,
      set: String(c.catalog_group || "").trim(),
      category: String(c.catalog_category_name || "").trim(),
      franchise: franchiseOf(c.catalog_category_name),
      number: String(c.card_number || "").trim(),
      rarity: String(c.rarity || "").trim(),
      subType: String(c.product_sub_type || "").trim(),
      language,
      langCode: langCodeFor(language),
      itemType: "card",
      gradeId: String(c.grade_id),
      company: g.company,
      gradeNumber: g.gradeNumber,
      gradeWord: g.gradeWord,
      gradeLabel: g.gradeLabel,
      gradeType: g.gradeType,
      gradeConfirmed: g.confirmed,
      cert: id, // export has no real cert; the owned-product id is the stable unique number.
      _price: num(c.market_price), // temp: used to rank by value below, then stripped.
      image,
      imageRemote,
      imageBack: "", // collectr cards use the procedural slab back.
      imageBackRemote: "",
    };
  });

  const all = [...cards, ...loadManual()];

  // rank by market value (desc) so the chase cards lead, then bake an ordinal
  // "valueRank" used for client-side sorting. the raw dollar amount is used only
  // here and is stripped from the output - no prices ever ship to the browser.
  all.sort((a, b) => b._price - a._price);
  all.forEach((c, i) => {
    c.valueRank = i;
    delete c._price;
  });
  return all;
}

// fold in user-maintained items collectr can't export (e.g. graded comics).
function loadManual() {
  if (!existsSync(MANUAL)) return [];
  let arr;
  try {
    arr = JSON.parse(readFileSync(MANUAL, "utf8"));
  } catch (err) {
    console.warn(`! could not parse ${MANUAL}: ${err.message}`);
    return [];
  }
  if (!Array.isArray(arr)) return [];
  return arr.map((m, i) => {
    const id = String(m.id || `m${i + 1}`);
    const company = String(m.company || "CGC");
    const gradeNumber = String(m.gradeNumber ?? "");
    const language = String(m.language || "English");
    // comics are graded by cgc in blue (universal) cases - never the black slab.
    const itemType = m.itemType === "card" ? "card" : "comic";
    // a local image path ("/comics/foo.webp") is used as-is; a url is downloaded.
    const isLocal = typeof m.image === "string" && m.image.startsWith("/");
    // optional back cover (comics need the reverse in the 3d view). accepts a
    // local path ("/comics/foo-back.webp") used as-is, or a url cached at build.
    const backRaw = String(m.back || m.backImage || "").trim();
    const isBackLocal = backRaw.startsWith("/") && !backRaw.startsWith("//");
    return {
      id,
      productId: id,
      name: String(m.name || "Untitled").trim(),
      set: String(m.set || m.series || "").trim(),
      category: String(m.category || m.franchise || "").trim(),
      franchise: String(m.franchise || "Comics").trim(),
      number: String(m.number ?? m.issue ?? "").trim(),
      rarity: String(m.rarity || "").trim(),
      subType: String(m.subType || "").trim(),
      language,
      langCode: langCodeFor(language),
      itemType,
      gradeId: "manual",
      company,
      gradeNumber,
      gradeWord: String(m.gradeWord || "").trim(),
      gradeLabel: String(m.gradeLabel || (gradeNumber ? `${company} ${gradeNumber}` : company)),
      gradeType: m.gradeType || (itemType === "comic" ? "cgc_blue" : "generic"),
      gradeConfirmed: true,
      cert: String(m.cert || id),
      _price: num(m.price),
      image: isLocal ? m.image : `/cards/${id}.webp`,
      imageRemote: isLocal ? "" : String(m.image || ""),
      imageBack: backRaw ? (isBackLocal ? backRaw : `/cards/${id}-back.webp`) : "",
      imageBackRemote: backRaw && !isBackLocal ? backRaw : "",
    };
  });
}

async function downloadImages(cards) {
  mkdirSync(IMG_DIR, { recursive: true });

  // one job per remote image we manage under public/cards (front + optional
  // back cover). local images elsewhere are served as-is, so they're skipped.
  const jobs = [];
  for (const card of cards) {
    if (card.image.startsWith("/cards/") && card.imageRemote) {
      jobs.push({ label: card.name, local: card.image, url: card.imageRemote });
    }
    if (card.imageBack.startsWith("/cards/") && card.imageBackRemote) {
      jobs.push({ label: `${card.name} (back)`, local: card.imageBack, url: card.imageBackRemote });
    }
  }

  let ok = 0;
  let skipped = 0;
  let failed = 0;
  const CONCURRENCY = 8;
  let i = 0;

  async function worker() {
    while (i < jobs.length) {
      const job = jobs[i++];
      const dest = join(ROOT, "public", job.local.replace(/^\//, ""));
      if (existsSync(dest)) {
        skipped++;
        continue;
      }
      try {
        const res = await fetch(job.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw = Buffer.from(await res.arrayBuffer());
        // compress the cdn scan as it lands (it's often near-lossless). fall back
        // to the raw bytes if the re-encode isn't actually smaller. local/manual
        // scans aren't fetched here - run `npm run optimize:images` for those.
        let out = raw;
        try {
          const webp = await toWebp(raw);
          if (webp.length < raw.length) out = webp;
        } catch {
          // unsupported / non-image payload - keep the original bytes.
        }
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, out);
        ok++;
        process.stdout.write(`\r  downloaded ${ok + skipped}/${jobs.length}   `);
      } catch (err) {
        failed++;
        console.warn(`\n  ! ${job.label}: ${err.message}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  process.stdout.write("\n");
  console.log(`  images: ${ok} downloaded, ${skipped} cached, ${failed} failed`);
}

async function main() {
  if (!existsSync(RAW)) {
    console.error(`! raw export not found at ${RAW}`);
    console.error("  drop your collectr export there and re-run.");
    process.exit(1);
  }

  const raw = JSON.parse(readFileSync(RAW, "utf8"));
  const cards = clean(raw);

  mkdirSync(dirname(OUT_JSON), { recursive: true });
  writeFileSync(OUT_JSON, JSON.stringify(cards, null, 2));

  const unconfirmed = cards.filter((c) => !c.gradeConfirmed).length;
  console.log(`graded cards: ${cards.length}`);
  if (unconfirmed) console.log(`unconfirmed grade_ids: ${unconfirmed} card(s) rendered as neutral "GRADED"`);
  console.log(`wrote ${OUT_JSON}`);

  if (process.argv.includes("--no-download")) {
    console.log("skipping image download (--no-download).");
    return;
  }
  console.log("downloading card art into public/cards ...");
  await downloadImages(cards);
}

main();
