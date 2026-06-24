import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// shared writer for the per-card holo overrides authored in /admin/holo and now
// also from the card editor. it lives next to the dataset the gallery imports
// (@/data/holo-bounds.json) and is only used by the node-runtime admin routes.
const BOUNDS_PATH = path.join(process.cwd(), "src", "data", "holo-bounds.json");
const HOLO_TYPES = new Set(["full", "window", "reverse", "none"]);

type HoloWindow = { x: number; y: number; w: number; h: number };
type HoloOverride = { type?: string; window?: HoloWindow };

// merge ONE card's holo TYPE into holo-bounds.json, preserving any artwork window
// dialed in via /admin/holo. an empty/invalid type clears the type (reverting to
// the rarity heuristic); the whole entry is dropped when nothing is left, so a
// non-foil card never leaves a stray override behind.
export async function setHoloOverrideType(id: string, type: string): Promise<void> {
  if (!id) return;
  let bounds: Record<string, HoloOverride> = {};
  try {
    const parsed = JSON.parse(await readFile(BOUNDS_PATH, "utf8"));
    if (parsed && typeof parsed === "object") {
      bounds = parsed as Record<string, HoloOverride>;
    }
  } catch {
    // no file yet -> start fresh
  }
  const entry: HoloOverride = { ...bounds[id] };
  if (HOLO_TYPES.has(type)) entry.type = type;
  else delete entry.type;
  if (entry.type || entry.window) bounds[id] = entry;
  else delete bounds[id];
  await writeFile(BOUNDS_PATH, JSON.stringify(bounds, null, 2) + "\n", "utf8");
}
