// Builds a fully static export into `out/` for Cloudflare Pages.
//
// The /admin tools (api route handlers + editor pages) need a writable
// filesystem, which CF Pages/Workers don't have - and `output: export` can't
// include POST route handlers anyway. So we temporarily move them out of the app
// tree, run the export build, then always put them back (incl. crash recovery).
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const STASH = join(ROOT, ".export-stash");
// excluded from the public static build; kept for local `next dev` / `next start`.
const DIRS = ["src/app/api", "src/app/admin"];

const stashOf = (rel) => join(STASH, rel.replace(/[/\\]/g, "__"));

function restoreAll() {
  for (const rel of DIRS) {
    const from = stashOf(rel);
    const to = join(ROOT, rel);
    if (existsSync(from) && !existsSync(to)) renameSync(from, to);
  }
  if (existsSync(STASH)) {
    try {
      rmSync(STASH, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

// recover anything a previous, interrupted run left stashed.
restoreAll();

mkdirSync(STASH, { recursive: true });
for (const rel of DIRS) {
  const from = join(ROOT, rel);
  if (existsSync(from)) renameSync(from, stashOf(rel));
}

let status = 1;
try {
  const bin = join(
    ROOT,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "next.cmd" : "next",
  );
  const res = spawnSync(bin, ["build"], {
    stdio: "inherit",
    env: { ...process.env, EXPORT: "true" },
  });
  status = res.status ?? 1;
} finally {
  restoreAll();
}

if (status === 0) {
  // the export lands in the dev-safe distDir; move it to the conventional ./out
  // (the Cloudflare Pages output directory).
  const exportDir = join(ROOT, ".next-export");
  const outDir = join(ROOT, "out");
  if (existsSync(exportDir)) {
    rmSync(outDir, { recursive: true, force: true });
    renameSync(exportDir, outDir);
  }
  console.log("\n\u2713 static export ready in ./out  - deploy that to Cloudflare Pages");
}
process.exit(status);
