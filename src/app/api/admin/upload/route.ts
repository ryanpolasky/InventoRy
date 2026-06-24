import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import cards from "@/data/cards.json";
import { adminSecret, passwordOk } from "@/lib/adminAuth";

// runs on the node runtime (writes to the filesystem) and is never cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Side = "front" | "back";
type ArtItem = { id: string; name: string; image: string; imageBack: string };

const MAX_BYTES = 15 * 1024 * 1024; // 15 MB
// the only paths we ever write to: localized art under public/cards|comics.
// the dest is derived from the baked dataset (not user input), but we still
// pin the shape so a bad row can never escape those folders.
const SAFE_PATH = /^\/(cards|comics)\/[A-Za-z0-9._-]+\.(webp|png|jpe?g|avif|gif)$/i;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// magic-byte sniff: the file keeps its .webp path name, but the bytes must
// really be an image (browsers + three decode by content, like the cdn art).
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

export async function POST(req: Request): Promise<Response> {
  const secret = adminSecret();
  if (!secret) {
    return json({ error: "Uploader disabled - ADMIN_PASSWORD is not set on the server." }, 503);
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

  const id = String(form.get("id") ?? "");
  const side = String(form.get("side") ?? "front") as Side;
  if (side !== "front" && side !== "back") {
    return json({ error: "Field 'side' must be 'front' or 'back'." }, 400);
  }

  const card = (cards as ArtItem[]).find((c) => c.id === id);
  if (!card) return json({ error: `Unknown item id: ${id || "(empty)"}` }, 404);

  const rel = side === "front" ? card.image : card.imageBack;
  if (!rel || !SAFE_PATH.test(rel)) {
    return json(
      {
        error:
          side === "back"
            ? "This item has no back-cover slot to replace."
            : "This item has no replaceable local image.",
      },
      400,
    );
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return json({ error: "Missing image file." }, 400);
  if (file.size > MAX_BYTES) {
    return json({ error: `File too large (max ${MAX_BYTES / (1024 * 1024)} MB).` }, 413);
  }
  if (file.type && !file.type.startsWith("image/")) {
    return json({ error: "File must be an image." }, 415);
  }

  const buf = Buffer.from(await file.arrayBuffer());
  if (!looksLikeImage(buf)) {
    return json({ error: "That file doesn't look like an image." }, 415);
  }

  const dest = path.join(process.cwd(), "public", rel.replace(/^\//, ""));
  try {
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, buf);
  } catch (err) {
    return json({ error: `Failed to write file: ${(err as Error).message}` }, 500);
  }

  // version stamp lets the client bust its <img> cache after a replace.
  return json({ ok: true, id: card.id, name: card.name, side, path: rel, version: Date.now() });
}
