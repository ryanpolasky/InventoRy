// optimize-images.mjs
//
// one-time (and safely re-runnable) pass that re-encodes every webp under
// public/cards and public/comics to a sane quality. collectr's cdn and some
// comic scans ship near-lossless webp - a 762x1176 page weighing 2 MB - so this
// typically cuts those folders sharply with no visible loss.
//
// it only rewrites a file when the re-encode is meaningfully smaller (>=20%, see
// the noise-floor note in image-optim.mjs), so running it again after the first
// pass is a true no-op and already-tight files are left alone (no compounding
// lossy artifacts). re-run it anytime after dropping new manual scans (e.g.
// comics) into public/.
//
// usage:
//   node scripts/optimize-images.mjs              # apply in place
//   node scripts/optimize-images.mjs --dry-run    # report savings, write nothing
//   node scripts/optimize-images.mjs --quality 80 # override quality (default 82)
//
// everything lives under public/, which is git-tracked, so `git checkout public`
// reverts the whole pass if you don't like the result.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname, extname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { shrinkWebp, DEFAULT_QUALITY } from "./image-optim.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const DIRS = [join(ROOT, "public", "cards"), join(ROOT, "public", "comics")];

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const qIdx = args.indexOf("--quality");
const QUALITY = qIdx !== -1 ? Number(args[qIdx + 1]) : DEFAULT_QUALITY;

if (!Number.isFinite(QUALITY) || QUALITY < 1 || QUALITY > 100) {
  console.error(`! invalid --quality (got "${args[qIdx + 1]}"); expected 1-100`);
  process.exit(1);
}

function walk(dir) {
  let out = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out; // dir may not exist yet
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out = out.concat(walk(p));
    else if (e.isFile() && extname(e.name).toLowerCase() === ".webp") out.push(p);
  }
  return out;
}

function fmt(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

async function main() {
  const files = DIRS.flatMap(walk);
  if (!files.length) {
    console.log("no .webp files found under public/cards or public/comics.");
    return;
  }
  console.log(
    `${DRY ? "[dry-run] " : ""}optimizing ${files.length} webp @ quality ${QUALITY} ...\n`,
  );

  let before = 0;
  let after = 0;
  const wins = [];

  for (const file of files) {
    const buf = readFileSync(file);
    const res = await shrinkWebp(buf, { quality: QUALITY });
    before += res.before;
    after += res.after;
    if (res.changed) {
      wins.push({ file: relative(ROOT, file), orig: res.before, final: res.after });
      if (!DRY) writeFileSync(file, res.buf);
    }
  }

  // biggest absolute savings first - these are the files worth eyeballing.
  wins.sort((a, b) => b.orig - b.final - (a.orig - a.final));
  for (const w of wins.slice(0, 12)) {
    const pct = Math.round((1 - w.final / w.orig) * 100);
    console.log(`  -${pct}%\t${fmt(w.orig)} -> ${fmt(w.final)}\t${w.file}`);
  }
  if (wins.length > 12) console.log(`  ... and ${wins.length - 12} more`);

  const pct = before ? Math.round((1 - after / before) * 100) : 0;
  console.log(
    `\n${DRY ? "[dry-run] would change" : "changed"} ${wins.length}/${files.length} files`,
  );
  console.log(`total: ${fmt(before)} -> ${fmt(after)}  (-${pct}%)`);
  if (DRY) console.log("\nrun without --dry-run to apply.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
