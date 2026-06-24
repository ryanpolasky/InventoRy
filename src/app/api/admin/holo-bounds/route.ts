import { writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { adminSecret, passwordOk } from "@/lib/adminAuth";

// node runtime (writes to the filesystem), never cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BOUNDS_PATH = path.join(process.cwd(), "src", "data", "holo-bounds.json");
const HOLO_TYPES = new Set(["full", "window", "reverse", "none"]);

type HoloWindow = { x: number; y: number; w: number; h: number };
type HoloOverride = { type?: string; window?: HoloWindow };

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function clamp01(n: unknown): number {
  const v = typeof n === "number" && Number.isFinite(n) ? n : 0;
  return Math.min(1, Math.max(0, v));
}

// validate + normalize an incoming overrides map so a bad payload can't poison
// the dataset. drops anything that isn't a recognized type / numeric window.
function sanitize(raw: unknown): Record<string, HoloOverride> {
  const out: Record<string, HoloOverride> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || typeof value !== "object" || value === null) continue;
    const v = value as { type?: unknown; window?: unknown };
    const entry: HoloOverride = {};
    if (typeof v.type === "string" && HOLO_TYPES.has(v.type)) {
      entry.type = v.type;
    }
    if (v.window && typeof v.window === "object") {
      const w = v.window as Record<string, unknown>;
      entry.window = {
        x: clamp01(w.x),
        y: clamp01(w.y),
        w: clamp01(w.w),
        h: clamp01(w.h),
      };
    }
    if (entry.type || entry.window) out[id] = entry;
  }
  return out;
}

export async function GET(): Promise<Response> {
  try {
    const text = await readFile(BOUNDS_PATH, "utf8");
    return json({ ok: true, bounds: JSON.parse(text) });
  } catch {
    return json({ ok: true, bounds: {} });
  }
}

export async function POST(req: Request): Promise<Response> {
  const secret = adminSecret();
  if (!secret) {
    return json({ error: "Editor disabled - ADMIN_PASSWORD is not set on the server." }, 503);
  }

  let body: { password?: string; bounds?: unknown };
  try {
    body = (await req.json()) as { password?: string; bounds?: unknown };
  } catch {
    return json({ error: "Expected JSON body." }, 400);
  }

  if (!passwordOk(String(body.password ?? ""), secret)) {
    return json({ error: "Wrong password." }, 401);
  }

  const bounds = sanitize(body.bounds);
  try {
    await writeFile(BOUNDS_PATH, JSON.stringify(bounds, null, 2) + "\n", "utf8");
  } catch (err) {
    return json({ error: `Failed to write file: ${(err as Error).message}` }, 500);
  }

  return json({ ok: true, count: Object.keys(bounds).length });
}
