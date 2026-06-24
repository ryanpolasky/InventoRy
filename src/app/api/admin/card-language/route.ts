import { writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { adminSecret, passwordOk } from "@/lib/adminAuth";

// node runtime (rewrites the dataset on disk), never cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CARDS_PATH = path.join(process.cwd(), "src", "data", "cards.json");

// canonical language -> badge code. keep in sync with the client list in
// AdminPanel.tsx; unknown languages fall back to an explicit/derived code.
const LANG_CODES: Record<string, string> = {
  English: "EN",
  Japanese: "JP",
  Korean: "KR",
  Chinese: "ZH",
  French: "FR",
  German: "DE",
  Italian: "IT",
  Spanish: "ES",
  Portuguese: "PT",
  Dutch: "NL",
  Russian: "RU",
  Thai: "TH",
  Indonesian: "ID",
};

type CardRow = Record<string, unknown> & {
  id: string;
  language?: string;
  langCode?: string;
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export async function POST(req: Request): Promise<Response> {
  const secret = adminSecret();
  if (!secret) {
    return json({ error: "Editor disabled - ADMIN_PASSWORD is not set on the server." }, 503);
  }

  let body: { password?: string; id?: string; language?: string; langCode?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ error: "Expected JSON body." }, 400);
  }

  if (!passwordOk(String(body.password ?? ""), secret)) {
    return json({ error: "Wrong password." }, 401);
  }

  const id = String(body.id ?? "").trim();
  const language = String(body.language ?? "").trim();
  if (!id) return json({ error: "Missing card id." }, 400);
  if (!language || language.length > 40) return json({ error: "Invalid language." }, 400);

  // prefer the canonical code; else an explicit 1–4 letter code; else derived.
  let langCode = LANG_CODES[language];
  if (!langCode) {
    const explicit = String(body.langCode ?? "").trim().toUpperCase();
    langCode = /^[A-Z]{1,4}$/.test(explicit) ? explicit : language.slice(0, 2).toUpperCase();
  }

  let cards: CardRow[];
  try {
    cards = JSON.parse(await readFile(CARDS_PATH, "utf8")) as CardRow[];
  } catch (err) {
    return json({ error: `Failed to read dataset: ${(err as Error).message}` }, 500);
  }

  const card = cards.find((c) => c.id === id);
  if (!card) return json({ error: `Unknown card id: ${id}` }, 404);

  card.language = language;
  card.langCode = langCode;

  // match the build script's formatting (2-space, no trailing newline) so the
  // edit is a minimal diff against scripts/prepare-collection.mjs output.
  try {
    await writeFile(CARDS_PATH, JSON.stringify(cards, null, 2), "utf8");
  } catch (err) {
    return json({ error: `Failed to write dataset: ${(err as Error).message}` }, 500);
  }

  return json({ ok: true, id, language, langCode });
}
