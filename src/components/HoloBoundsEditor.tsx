"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import rawCards from "@/data/cards.json";
import type { GradedCard } from "@/lib/types";
import {
  defaultWindowFor,
  holoTypeFor,
  type HoloType,
  type HoloWindow,
} from "@/lib/holo";
import { AdminShell, StatusNote, useAdminPassword } from "./admin/AdminShell";
import ItemPicker, { type PickerItem } from "./admin/ItemPicker";

type Override = { type?: HoloType; window?: HoloWindow };
type Overrides = Record<string, Override>;

// only cards can foil, and the heuristic guess never changes - resolve the whole
// list (and its search text) once at module scope instead of on every keystroke.
type Entry = { card: GradedCard; guess: HoloType; hay: string };
const ENTRIES: Entry[] = (rawCards as GradedCard[])
  .filter((c) => c.itemType === "card")
  .map((card) => ({
    card,
    guess: holoTypeFor(card),
    hay: `${card.name} ${card.set} ${card.rarity} ${card.subType}`.toLowerCase(),
  }))
  .sort((a, b) => a.card.name.localeCompare(b.card.name));
const BY_ID = new Map(ENTRIES.map((e) => [e.card.id, e]));

const TYPES: { value: HoloType; label: string; hint: string }[] = [
  { value: "full", label: "Full art", hint: "whole card foils" },
  { value: "window", label: "Window", hint: "only the artwork window" },
  { value: "reverse", label: "Reverse", hint: "everything but the window" },
  { value: "none", label: "None", hint: "matte, no foil" },
];

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export default function HoloBoundsEditor() {
  const { pw, setPw } = useAdminPassword();
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // types and windows live in separate maps on purpose: dragging the rect only
  // touches `windows`, so the card list (which depends on `types`) stays put
  // instead of re-filtering on every pointer frame.
  const [types, setTypes] = useState<Record<string, HoloType>>({});
  const [windows, setWindows] = useState<Record<string, HoloWindow>>({});
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const deferredQuery = useDeferredValue(query);

  const boxRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: "move" | "nw" | "ne" | "sw" | "se";
    startX: number;
    startY: number;
    box: DOMRect;
    orig: HoloWindow;
  } | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/admin/holo-bounds")
      .then((r) => r.json())
      .then((d: { bounds?: Overrides }) => {
        if (!live || !d.bounds) return;
        const t: Record<string, HoloType> = {};
        const w: Record<string, HoloWindow> = {};
        for (const [id, ov] of Object.entries(d.bounds)) {
          if (ov?.type) t[id] = ov.type;
          if (ov?.window) w[id] = ov.window;
        }
        setTypes(t);
        setWindows(w);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // which cards carry a hand-dialled window, as a value that only changes when
  // the SET changes - so dragging an existing window leaves the list memo alone.
  const windowKeys = useMemo(() => Object.keys(windows).sort().join("|"), [windows]);
  const windowIds = useMemo(
    () => new Set(windowKeys ? windowKeys.split("|") : []),
    [windowKeys],
  );

  const items = useMemo<PickerItem[]>(() => {
    const q = deferredQuery.trim().toLowerCase();
    const out: PickerItem[] = [];
    for (const { card, guess, hay } of ENTRIES) {
      const override = types[card.id];
      const type = override ?? guess;
      if (!showAll && type === "none") continue;
      if (q && !hay.includes(q)) continue;
      out.push({
        id: card.id,
        title: card.name,
        subtitle: `${card.rarity || "—"} · ${card.subType || "—"}`,
        thumb: card.image,
        marked: !!override || windowIds.has(card.id),
        badges: [{ text: type, tone: override ? "iris" : "mute" }],
      });
    }
    return out;
  }, [deferredQuery, showAll, types, windowIds]);

  const selected = BY_ID.get(selectedId ?? "") ?? null;
  const card = selected?.card ?? null;
  const effType: HoloType = selected ? types[selected.card.id] ?? selected.guess : "none";
  const effWindow: HoloWindow = card
    ? windows[card.id] ?? defaultWindowFor()
    : { x: 0, y: 0, w: 1, h: 1 };
  const hasOverride = !!card && (card.id in types || card.id in windows);

  const pick = useCallback((id: string) => {
    setSelectedId(id);
    setMsg(null);
  }, []);

  function setType(id: string, type: HoloType) {
    setTypes((t) => ({ ...t, [id]: type }));
    setDirty(true);
    setMsg(null);
  }

  function setWindow(id: string, win: HoloWindow) {
    setWindows((w) => ({ ...w, [id]: win }));
    setDirty(true);
  }

  function resetCard(id: string) {
    setTypes((t) => {
      const next = { ...t };
      delete next[id];
      return next;
    });
    setWindows((w) => {
      const next = { ...w };
      delete next[id];
      return next;
    });
    setDirty(true);
    setMsg(null);
  }

  function startDrag(
    e: ReactPointerEvent,
    mode: "move" | "nw" | "ne" | "sw" | "se",
  ) {
    const box = boxRef.current?.getBoundingClientRect();
    if (!card || !box) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    // the rect is measured once per drag, not once per pointer frame.
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, box, orig: { ...effWindow } };
  }

  function onMove(e: ReactPointerEvent) {
    const d = dragRef.current;
    if (!d || !card) return;
    const dx = (e.clientX - d.startX) / d.box.width;
    const dy = (e.clientY - d.startY) / d.box.height;
    let { x, y, w, h } = d.orig;
    const MIN = 0.04;
    if (d.mode === "move") {
      x = clamp(x + dx, 0, 1 - w);
      y = clamp(y + dy, 0, 1 - h);
    } else {
      if (d.mode.includes("w")) {
        const nx = clamp(x + dx, 0, x + w - MIN);
        w += x - nx;
        x = nx;
      }
      if (d.mode.includes("e")) w = clamp(w + dx, MIN, 1 - x);
      if (d.mode.includes("n")) {
        const ny = clamp(y + dy, 0, y + h - MIN);
        h += y - ny;
        y = ny;
      }
      if (d.mode.includes("s")) h = clamp(h + dy, MIN, 1 - y);
    }
    setWindow(card.id, { x, y, w, h });
  }

  function endDrag(e: ReactPointerEvent) {
    if (dragRef.current) dragRef.current = null;
    (e.target as Element).releasePointerCapture?.(e.pointerId);
  }

  async function save() {
    if (!pw) {
      setMsg({ kind: "err", text: "Enter the admin password first." });
      return;
    }
    const bounds: Overrides = {};
    for (const id of new Set([...Object.keys(types), ...Object.keys(windows)])) {
      const entry: Override = {};
      if (types[id]) entry.type = types[id];
      if (windows[id]) entry.window = windows[id];
      if (entry.type || entry.window) bounds[id] = entry;
    }

    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/holo-bounds", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: pw, bounds }),
      });
      const data = (await res.json()) as { ok?: boolean; count?: number; error?: string };
      if (!res.ok || !data.ok) {
        setMsg({ kind: "err", text: data.error || `Save failed (${res.status}).` });
        return;
      }
      setDirty(false);
      setMsg({ kind: "ok", text: `Saved ${data.count} override(s). Reload the gallery to see the foil.` });
    } catch (err) {
      setMsg({ kind: "err", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const showRect = effType === "window" || effType === "reverse";

  return (
    <AdminShell
      tab="holo"
      subtitle="set the foil type + artwork window per card"
      pw={pw}
      onPw={setPw}
      actions={
        <>
          {msg && <StatusNote kind={msg.kind}>{msg.text}</StatusNote>}
          <button
            type="button"
            onClick={save}
            disabled={busy || !dirty}
            className="inline-flex h-[38px] items-center gap-2 rounded-xl bg-iris px-4 text-sm font-semibold text-void transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? "Saving…" : dirty ? "Save changes" : "Saved"}
          </button>
        </>
      }
    >
      <ItemPicker
        items={items}
        selectedId={selectedId}
        onSelect={pick}
        query={query}
        onQuery={setQuery}
        placeholder="Search cards…"
        toolbar={
          <label className="flex items-center gap-2 px-1 font-mono text-[10px] uppercase tracking-wider text-mute">
            <input
              type="checkbox"
              checked={showAll}
              onChange={(e) => setShowAll(e.target.checked)}
              className="accent-iris"
            />
            show non-foil cards too
          </label>
        }
      />

      <div className="min-h-0 lg:overflow-y-auto">
          <section className="rounded-2xl border border-edge bg-panel/60 p-5">
            {!card ? (
              <div className="flex h-full min-h-[40vh] items-center justify-center text-center text-sm text-mute">
                pick a card to set its foil
              </div>
            ) : (
              <div className="flex flex-col gap-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-xl font-semibold">{card.name}</h2>
                    <p className="truncate font-mono text-[10px] uppercase tracking-[0.18em] text-mute">
                      {card.rarity || "—"} · {card.subType || "—"} · {card.id}
                    </p>
                  </div>
                  {hasOverride && (
                    <button
                      type="button"
                      onClick={() => resetCard(card.id)}
                      className="shrink-0 rounded-lg border border-edge px-2.5 py-1 font-mono text-[9px] uppercase tracking-wider text-mute transition-colors hover:border-psa/50 hover:text-psa"
                    >
                      reset
                    </button>
                  )}
                </div>

                <div className="grid gap-5 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
                  {/* art + window overlay */}
                  <div className="flex flex-col items-center">
                  <div
                    ref={boxRef}
                    className="relative w-full max-w-[320px] select-none overflow-hidden rounded-lg border border-edge bg-ink"
                    onPointerMove={onMove}
                    onPointerUp={endDrag}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={card.image}
                      alt={card.name}
                      className="block w-full select-none"
                      draggable={false}
                    />

                    {/* dim the NON-foil area so the foil region reads clearly */}
                    {showRect && (
                      <div
                        className="pointer-events-none absolute inset-0"
                        style={{
                          background: "rgba(2,2,7,0.55)",
                          // for window: keep dim outside the rect; for reverse: dim inside.
                          clipPath:
                            effType === "window"
                              ? `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${effWindow.x * 100}% ${effWindow.y * 100}%, ${effWindow.x * 100}% ${(effWindow.y + effWindow.h) * 100}%, ${(effWindow.x + effWindow.w) * 100}% ${(effWindow.y + effWindow.h) * 100}%, ${(effWindow.x + effWindow.w) * 100}% ${effWindow.y * 100}%, ${effWindow.x * 100}% ${effWindow.y * 100}%)`
                              : undefined,
                        }}
                      />
                    )}
                    {showRect && effType === "reverse" && (
                      <div
                        className="pointer-events-none absolute"
                        style={{
                          left: `${effWindow.x * 100}%`,
                          top: `${effWindow.y * 100}%`,
                          width: `${effWindow.w * 100}%`,
                          height: `${effWindow.h * 100}%`,
                          background: "rgba(2,2,7,0.55)",
                        }}
                      />
                    )}

                    {/* holo tint hint over the foil region */}
                    {showRect && (
                      <div
                        className="pointer-events-none absolute opacity-50 mix-blend-screen"
                        style={{
                          left: `${effWindow.x * 100}%`,
                          top: `${effWindow.y * 100}%`,
                          width: `${effWindow.w * 100}%`,
                          height: `${effWindow.h * 100}%`,
                          background:
                            "linear-gradient(115deg, rgba(103,232,249,0.5), rgba(167,139,250,0.5) 45%, rgba(244,114,182,0.5) 75%, rgba(252,165,165,0.5))",
                          display: effType === "reverse" ? "none" : "block",
                        }}
                      />
                    )}
                    {/* the draggable window rect */}
                    {showRect && (
                      <div
                        className="absolute cursor-move border-2 border-iris2 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
                        style={{
                          left: `${effWindow.x * 100}%`,
                          top: `${effWindow.y * 100}%`,
                          width: `${effWindow.w * 100}%`,
                          height: `${effWindow.h * 100}%`,
                          touchAction: "none",
                        }}
                        onPointerDown={(e) => startDrag(e, "move")}
                      >
                        {(["nw", "ne", "sw", "se"] as const).map((corner) => (
                          <span
                            key={corner}
                            onPointerDown={(e) => startDrag(e, corner)}
                            className="absolute h-3 w-3 rounded-full border border-void bg-iris2"
                            style={{
                              left: corner.includes("w") ? -6 : undefined,
                              right: corner.includes("e") ? -6 : undefined,
                              top: corner.includes("n") ? -6 : undefined,
                              bottom: corner.includes("s") ? -6 : undefined,
                              cursor: `${corner}-resize`,
                              touchAction: "none",
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <p className="mt-3 text-center text-xs text-mute">
                    {effType === "full" && "The whole card foils - no window needed."}
                    {effType === "window" && "Drag the box over the artwork window."}
                    {effType === "reverse" && "Box = the matte artwork; everything else foils."}
                    {effType === "none" && "Matte card - no foil."}
                  </p>
                  </div>

                  <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-2 gap-2">
                      {TYPES.map((t) => (
                        <button
                          key={t.value}
                          type="button"
                          onClick={() => setType(card.id, t.value)}
                          title={t.hint}
                          className={`rounded-lg border px-2 py-2 text-center transition-colors ${
                            effType === t.value
                              ? "border-iris/60 bg-iris/15 text-bone"
                              : "border-edge text-mute hover:border-white/25 hover:text-bone"
                          }`}
                        >
                          <span className="block text-xs font-semibold">{t.label}</span>
                          <span className="block font-mono text-[8px] uppercase tracking-wider text-mute">
                            {t.hint}
                          </span>
                        </button>
                      ))}
                    </div>

                    {showRect && (
                      <div className="grid grid-cols-4 gap-2">
                        {(["x", "y", "w", "h"] as const).map((k) => (
                          <label key={k} className="block">
                            <span className="font-mono text-[9px] uppercase tracking-wider text-mute">
                              {k}
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={1}
                              step={0.005}
                              value={Number(effWindow[k].toFixed(3))}
                              onChange={(e) =>
                                setWindow(card.id, {
                                  ...effWindow,
                                  [k]: clamp(parseFloat(e.target.value) || 0, 0, 1),
                                })
                              }
                              className="mt-1 w-full rounded-md border border-edge bg-ink px-2 py-1 font-mono text-xs text-bone outline-none focus:border-iris"
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
      </div>
    </AdminShell>
  );
}
