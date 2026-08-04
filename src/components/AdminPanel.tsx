"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import rawCards from "@/data/cards.json";
import type { GradedCard } from "@/lib/types";
import CollectibleEditor from "./CollectibleEditor";
import { AdminShell, useAdminPassword } from "./admin/AdminShell";
import ItemPicker, { type PickerBadge, type PickerItem } from "./admin/ItemPicker";

// the baked dataset is the source of truth for the picker. (edits write to disk;
// the list labels refresh on the next page load - the editor says as much.)
// pre-sorted + pre-lowercased once at module scope so a keystroke never re-sorts
// the whole collection: comics first (the usual reason you're here), then name.
type Entry = { item: GradedCard; hay: string };
const ENTRIES: Entry[] = (rawCards as unknown as GradedCard[])
  .map((item) => ({
    item,
    hay: `${item.name} ${item.set} ${item.gradeLabel} ${item.franchise} ${item.number} ${item.rarity} ${item.subType}`.toLowerCase(),
  }))
  .sort(
    (a, b) =>
      Number(b.item.itemType === "comic") - Number(a.item.itemType === "comic") ||
      a.item.name.localeCompare(b.item.name),
  );
const BY_ID = new Map(ENTRIES.map((e) => [e.item.id, e.item]));
const COMICS = ENTRIES.filter((e) => e.item.itemType === "comic").length;

type Filter = "all" | "card" | "comic";
const FILTERS: { value: Filter; label: string; count: number }[] = [
  { value: "all", label: "all", count: ENTRIES.length },
  { value: "card", label: "cards", count: ENTRIES.length - COMICS },
  { value: "comic", label: "comics", count: COMICS },
];

export default function AdminPanel() {
  const { pw, setPw } = useAdminPassword();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [holoOverrides, setHoloOverrides] = useState<Record<string, { type?: string }>>({});
  // keeps typing responsive: the list re-filters at a lower priority.
  const deferredQuery = useDeferredValue(query);

  // fetched once for the whole session - the editor used to refetch this on
  // every single item you clicked.
  useEffect(() => {
    let live = true;
    fetch("/api/admin/holo-bounds")
      .then((r) => r.json())
      .then((d: { bounds?: Record<string, { type?: string }> }) => {
        if (live && d.bounds) setHoloOverrides(d.bounds);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const items = useMemo<PickerItem[]>(() => {
    const q = deferredQuery.trim().toLowerCase();
    const out: PickerItem[] = [];
    for (const { item, hay } of ENTRIES) {
      if (filter !== "all" && item.itemType !== filter) continue;
      if (q && !hay.includes(q)) continue;
      const badges: PickerBadge[] = [];
      if (item.langCode && item.langCode !== "EN") badges.push({ text: item.langCode });
      if (item.gradeLabel) badges.push({ text: item.gradeLabel });
      if (item.itemType === "comic") badges.push({ text: "comic", tone: "cyan" });
      out.push({
        id: item.id,
        title: item.name,
        subtitle: item.set || item.franchise,
        thumb: item.image,
        badges,
      });
    }
    return out;
  }, [deferredQuery, filter]);

  const selected = creating ? null : BY_ID.get(selectedId ?? "") ?? null;

  const pick = useCallback((id: string) => {
    setCreating(false);
    setSelectedId(id);
  }, []);

  function startNew() {
    setCreating(true);
    setSelectedId(null);
  }

  // mirror a saved foil choice so re-picking the item (without a reload) is right.
  const rememberHolo = useCallback((id: string, type: string) => {
    setHoloOverrides((o) => {
      const entry = { ...o[id] };
      if (type) entry.type = type;
      else delete entry.type;
      return { ...o, [id]: entry };
    });
  }, []);

  const showEditor = creating || !!selected;

  return (
    <AdminShell
      tab="collectibles"
      subtitle="create · edit every field · replace art"
      pw={pw}
      onPw={setPw}
    >
      <ItemPicker
        items={items}
        selectedId={creating ? null : selectedId}
        onSelect={pick}
        query={query}
        onQuery={setQuery}
        placeholder="Search the collection…"
        above={
          <button
            type="button"
            onClick={startNew}
            className={`flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2.5 font-mono text-[11px] uppercase tracking-[0.18em] transition-colors ${
              creating
                ? "border-iris/60 bg-iris/15 text-bone"
                : "border-dashed border-edge text-mute hover:border-iris hover:text-bone"
            }`}
          >
            + New collectible
          </button>
        }
        toolbar={
          <div className="flex gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => setFilter(f.value)}
                className={`flex-1 rounded-lg border px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.16em] transition-colors ${
                  filter === f.value
                    ? "border-iris/60 bg-iris/15 text-bone"
                    : "border-edge text-mute hover:text-bone"
                }`}
              >
                {f.label} <span className="tnum opacity-60">{f.count}</span>
              </button>
            ))}
          </div>
        }
      />

      {showEditor ? (
        <div className="min-h-0 lg:overflow-y-auto">
          <CollectibleEditor
            key={selected?.id ?? "new"}
            pw={pw}
            item={selected}
            holoOverrides={holoOverrides}
            onHoloChange={rememberHolo}
          />
        </div>
      ) : (
        <section className="flex min-h-[40vh] items-center justify-center rounded-2xl border border-dashed border-edge bg-panel/40 p-8 text-center">
          <p className="max-w-xs text-sm text-mute">
            pick an item on the left to edit it, or start a new one.
            <span className="mt-2 block font-mono text-[10px] uppercase tracking-[0.18em] text-mute/70">
              press / to search
            </span>
          </p>
        </section>
      )}
    </AdminShell>
  );
}
