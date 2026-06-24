"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import rawCards from "@/data/cards.json";
import type { GradedCard } from "@/lib/types";
import Wordmark from "./Wordmark";
import CollectibleEditor from "./CollectibleEditor";

// the baked dataset is the source of truth for the picker. (edits write to disk;
// the list labels refresh on the next page load - the editor says as much.)
const ITEMS = rawCards as unknown as GradedCard[];

const PW_KEY = "inventory-admin-pw";

export default function AdminPanel() {
  const [pw, setPw] = useState("");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // keep the password for the tab so a reload doesn't make you retype it.
  useEffect(() => {
    const saved = sessionStorage.getItem(PW_KEY);
    if (saved) setPw(saved);
  }, []);
  useEffect(() => {
    if (pw) sessionStorage.setItem(PW_KEY, pw);
    else sessionStorage.removeItem(PW_KEY);
  }, [pw]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q
      ? ITEMS.filter(
          (it) =>
            it.name.toLowerCase().includes(q) ||
            (it.set ?? "").toLowerCase().includes(q) ||
            it.gradeLabel.toLowerCase().includes(q),
        )
      : ITEMS;
    // comics first (the most likely thing you're here to edit), then by name.
    return [...base].sort(
      (a, b) =>
        Number(b.itemType === "comic") - Number(a.itemType === "comic") ||
        a.name.localeCompare(b.name),
    );
  }, [query]);

  const selected = useMemo(
    () => (creating ? null : ITEMS.find((it) => it.id === selectedId) ?? null),
    [selectedId, creating],
  );

  function pick(it: GradedCard) {
    setCreating(false);
    setSelectedId(it.id);
  }
  function startNew() {
    setCreating(true);
    setSelectedId(null);
  }

  const showEditor = creating || !!selected;

  return (
    <main className="min-h-screen bg-void px-5 py-10 text-bone sm:px-10">
      <div className="mx-auto max-w-5xl">
        {/* header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight">
              <Wordmark /> · admin
            </h1>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.22em] text-mute">
              create · edit every field · replace cover art · set language
            </p>
          </div>
          <div className="flex items-center gap-4">
            <Link
              href="/admin/holo"
              className="font-mono text-[10px] uppercase tracking-[0.2em] text-mute underline-offset-4 transition-colors hover:text-bone hover:underline"
            >
              holo editor
            </Link>
            <Link
              href="/"
              className="font-mono text-[10px] uppercase tracking-[0.2em] text-mute underline-offset-4 transition-colors hover:text-bone hover:underline"
            >
              &larr; back to vault
            </Link>
          </div>
        </div>

        {/* password */}
        <label className="mt-7 block">
          <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-mute">
            Admin password
          </span>
          <input
            type="password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            placeholder="ADMIN_PASSWORD"
            autoComplete="current-password"
            className="mt-2 w-full max-w-sm rounded-xl border border-edge bg-ink px-4 py-2.5 font-mono text-sm text-bone outline-none transition-colors placeholder:text-mute/50 focus:border-iris"
          />
        </label>

        {/* unified: pick an item (or start new) on the left, edit on the right */}
        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          {/* item picker */}
          <section className="rounded-2xl border border-edge bg-panel/60 p-4">
            <button
              onClick={startNew}
              className={`mb-3 flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2.5 font-mono text-[11px] uppercase tracking-[0.18em] transition-colors ${
                creating
                  ? "border-iris/60 bg-iris/15 text-bone"
                  : "border-dashed border-edge text-mute hover:border-iris hover:text-bone"
              }`}
            >
              + New collectible
            </button>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search items…"
              className="w-full rounded-lg border border-edge bg-ink px-3 py-2 text-sm text-bone outline-none transition-colors placeholder:text-mute/50 focus:border-iris"
              spellCheck={false}
            />
            <div className="mt-3 max-h-[56vh] space-y-1 overflow-y-auto pr-1">
              {filtered.map((it) => {
                const active = !creating && it.id === selectedId;
                return (
                  <button
                    key={it.id}
                    onClick={() => pick(it)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                      active
                        ? "border-iris/60 bg-iris/15"
                        : "border-transparent hover:border-edge hover:bg-white/5"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-bone">{it.name}</span>
                      <span className="block truncate font-mono text-[10px] uppercase tracking-wider text-mute">
                        {it.set || it.gradeLabel}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {it.langCode && it.langCode !== "EN" && (
                        <span className="rounded-md border border-edge px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-wider text-mute">
                          {it.langCode}
                        </span>
                      )}
                      {it.itemType === "comic" && (
                        <span className="rounded-md border border-iris2/40 bg-iris2/10 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-wider text-iris2">
                          comic
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <p className="px-2 py-6 text-center text-sm text-mute">no matches</p>
              )}
            </div>
          </section>

          {/* editor */}
          {showEditor ? (
            <CollectibleEditor key={selected?.id ?? "new"} pw={pw} item={selected} />
          ) : (
            <section className="flex items-center justify-center rounded-2xl border border-edge bg-panel/60 p-5 text-center text-sm text-mute">
              pick an item to edit, or start a new one
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
