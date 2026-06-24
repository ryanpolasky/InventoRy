# InventoRy

> a scrollable portfolio of Ryan's graded card slabs. click any card to pull it
> out and turn the graded slab over in 3d.

built from a [Collectr](https://getcollectr.com) export. raw / ungraded cards
are filtered out, so this is the graded shelf only.

## stack

next.js 16 (app router) · react 19 · react-three-fiber + drei · tailwind ·
typescript. the gallery is plain dom (fast with 100+ cards); the 3d slab only
mounts once you open a card.

## getting started

```bash
npm install
npm run prepare:cards   # build src/data/cards.json + download card art
npm run dev             # http://localhost:3000
```

`prepare:cards` reads `data/collectr_collection.json`, drops ungraded cards,
maps each `grade_id` to a real grade, writes `src/data/cards.json`, and
downloads every card image into `public/cards/<id>.webp` so the dom gallery and
the webgl texture are both same-origin. pass `--no-download` to regenerate the
json without re-fetching art.

## refreshing the collection

drop a new Collectr export at `data/collectr_collection.json` and re-run
`npm run prepare:cards`.

## comics & other manual items

cards come from Collectr; graded comics (and any one-off) are added by hand in
`data/manual-items.json` (see `data/manual-items.example.json`). each entry is
merged in by `prepare:cards`:

- `image` / `back` — front and (optional) back cover. a local path under
  `public/` (`/comics/akira-27.webp`) is used as-is; a url is downloaded and
  cached at build. files keep a `.webp` name even if the bytes are png/jpeg — the
  dom gallery and the webgl texture both decode by content, like the Collectr art.
- comics get a CGC blue slab, take a 2×2 "bento" footprint in the grid, and show
  the real `back` scan when you turn the slab over in 3d.

re-run `npm run prepare:cards` after editing (pass `--no-download` to skip remote
fetches).

## admin uploader (optional)

`/admin` is a password-gated tool to swap cover art without a rebuild: any item's
front, plus comic backs. it writes straight into `public/cards` / `public/comics`,
so it only persists when the app runs on a node server with a writable disk
(local `dev`/`start` or a self-host) — not on static/serverless hosts.

set `ADMIN_PASSWORD` in `.env.local` (see `.env.example`) to enable it; leave it
unset and the endpoint returns 503. reload the gallery after a replace to see the
new art.

## deploy (Cloudflare Pages — static)

the public site is fully static (baked data + local art + client-side 3d), so it
ships to Cloudflare Pages with no server:

```bash
npm run build:static   # → static site in ./out
```

`build:static` runs `next build` with `output: export` (in a separate distDir, so
it can run while `next dev` is up). it first moves the local-only `/admin` routes
+ pages out of the build — they need a writable filesystem (CF has none), and a
static export can't include POST handlers — then restores them automatically.

Cloudflare Pages project settings:

- build command: `npm run build:static`
- output directory: `out`
- no env vars needed (`ADMIN_PASSWORD` is local-only)

edit art / language / holo windows locally with the `/admin` tools, commit, and CF
rebuilds the static site.

## the grade map (important)

the Collectr export only stores a numeric `grade_id`, never the printed grade.
the lookup that turns `11` into `PSA 10` lives at the top of
`scripts/prepare-collection.mjs` in `GRADE_MAP`. the common grades are mapped;
a handful of rare `grade_id`s are left `null` and render as a neutral `GRADED`
slab until confirmed.

to fix or add a row:

```js
const GRADE_MAP = {
  "11": { company: "PSA", grade: "10" },
  "12": { company: "CGC", grade: "10" },
  // company is PSA | CGC | BGS | SGC  (drives the slab styling)
  "53": { company: "BGS", grade: "9.5" }, // example: confirm an unknown id
};
```

then re-run `npm run prepare:cards`.

## structure

```
data/collectr_collection.json   # raw export (input)
scripts/prepare-collection.mjs  # filter + grade-map + image download
src/data/cards.json             # baked, graded-only dataset (generated)
src/lib/grades.ts               # per-company slab colors + formatting
src/lib/slabTextures.ts         # procedural slab label / barcode / back
src/components/Gallery.tsx      # scrollable portfolio + search/sort/filter
src/components/CardTile.tsx     # pointer-reactive gallery tile
src/components/InspectModal.tsx # pull-out overlay + dossier
src/components/SlabCanvas.tsx   # r3f canvas, studio lighting, orbit controls
src/components/Slab.tsx         # the 3d graded slab model
```

prices are Collectr market estimates, not appraisals.
