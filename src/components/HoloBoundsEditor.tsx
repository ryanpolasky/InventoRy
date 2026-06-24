"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import Link from "next/link";
import rawCards from "@/data/cards.json";
import Wordmark from "./Wordmark";
import type { GradedCard } from "@/lib/types";
import {
  defaultWindowFor,
  holoTypeFor,
  type HoloType,
  type HoloWindow,
} from "@/lib/holo";

type Override = { type?: HoloType; window?: HoloWindow };
type Overrides = Record<string, Override>;

const CARDS = (rawCards as GradedCard[]).filter((c) => c.itemType === "card");
const PW_KEY = "inventory-admin-pw";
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
  const [pw, setPw] = useState("");
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Overrides>({});
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const boxRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: "move" | "nw" | "ne" | "sw" | "se";
    startX: number;
    startY: number;
    orig: HoloWindow;
  } | null>(null);

  // restore the shared admin password + load any saved bounds.
  useEffect(() => {
    const saved = sessionStorage.getItem(PW_KEY);
    if (saved) setPw(saved);
    fetch("/api/admin/holo-bounds")
      .then((r) => r.json())
      .then((d: { bounds?: Overrides }) => {
        if (d.bounds) setOverrides(d.bounds);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (pw) sessionStorage.setItem(PW_KEY, pw);
  }, [pw]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CARDS.filter((c) => {
      const heuristic = holoTypeFor(c);
      const type = overrides[c.id]?.type ?? heuristic;
      if (!showAll && type === "none") return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.set.toLowerCase().includes(q) ||
        c.rarity.toLowerCase().includes(q) ||
        c.subType.toLowerCase().includes(q)
      );
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [query, showAll, overrides]);

  const selected = useMemo(
    () => CARDS.find((c) => c.id === selectedId) ?? null,
    [selectedId],
  );

  const effType: HoloType = selected
    ? overrides[selected.id]?.type ?? holoTypeFor(selected)
    : "none";
  const effWindow: HoloWindow = selected
    ? overrides[selected.id]?.window ?? defaultWindowFor()
    : { x: 0, y: 0, w: 1, h: 1 };

  const setType = useCallback(
    (id: string, type: HoloType) => {
      setOverrides((o) => ({ ...o, [id]: { ...o[id], type } }));
      setDirty(true);
      setMsg(null);
    },
    [],
  );

  const setWindow = useCallback(
    (id: string, win: HoloWindow) => {
      setOverrides((o) => ({ ...o, [id]: { ...o[id], window: win } }));
      setDirty(true);
    },
    [],
  );

  const resetCard = useCallback((id: string) => {
    setOverrides((o) => {
      const next = { ...o };
      delete next[id];
      return next;
    });
    setDirty(true);
    setMsg(null);
  }, []);

  function startDrag(
    e: ReactPointerEvent,
    mode: "move" | "nw" | "ne" | "sw" | "se",
  ) {
    if (!selected) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, orig: { ...effWindow } };
  }

  function onMove(e: ReactPointerEvent) {
    const d = dragRef.current;
    const box = boxRef.current?.getBoundingClientRect();
    if (!d || !box || !selected) return;
    const dx = (e.clientX - d.startX) / box.width;
    const dy = (e.clientY - d.startY) / box.height;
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
    setWindow(selected.id, { x, y, w, h });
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
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/holo-bounds", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: pw, bounds: overrides }),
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
    <main className="min-h-screen bg-void px-5 py-10 text-bone sm:px-10">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight">
              <Wordmark /> · holo editor
            </h1>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.22em] text-mute">
              set the foil type + artwork window per card
            </p>
          </div>
          <div className="flex items-center gap-4">
            <Link
              href="/admin"
              className="font-mono text-[10px] uppercase tracking-[0.2em] text-mute underline-offset-4 transition-colors hover:text-bone hover:underline"
            >
              art uploader
            </Link>
            <Link
              href="/"
              className="font-mono text-[10px] uppercase tracking-[0.2em] text-mute underline-offset-4 transition-colors hover:text-bone hover:underline"
            >
              &larr; back to vault
            </Link>
          </div>
        </div>

        <div className="mt-7 flex flex-wrap items-end gap-4">
          <label className="block">
            <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-mute">
              Admin password
            </span>
            <input
              type="password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              placeholder="ADMIN_PASSWORD"
              autoComplete="current-password"
              className="mt-2 w-full max-w-xs rounded-xl border border-edge bg-ink px-4 py-2.5 font-mono text-sm text-bone outline-none transition-colors placeholder:text-mute/50 focus:border-iris"
            />
          </label>
          <button
            onClick={save}
            disabled={busy || !dirty}
            className="inline-flex h-[42px] items-center gap-2 rounded-xl bg-iris px-5 text-sm font-semibold text-void transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? "Saving…" : dirty ? "Save changes" : "Saved"}
          </button>
          {msg && (
            <p
              className={`rounded-lg border px-3 py-2 text-sm ${
                msg.kind === "ok"
                  ? "border-iris2/40 bg-iris2/10 text-iris2"
                  : "border-psa/50 bg-psa/10 text-psa"
              }`}
            >
              {msg.text}
            </p>
          )}
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          {/* card picker */}
          <section className="rounded-2xl border border-edge bg-panel/60 p-4">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search cards…"
              className="w-full rounded-lg border border-edge bg-ink px-3 py-2 text-sm text-bone outline-none transition-colors placeholder:text-mute/50 focus:border-iris"
              spellCheck={false}
            />
            <label className="mt-2 flex items-center gap-2 px-1 font-mono text-[10px] uppercase tracking-wider text-mute">
              <input
                type="checkbox"
                checked={showAll}
                onChange={(e) => setShowAll(e.target.checked)}
                className="accent-iris"
              />
              show non-foil cards too
            </label>
            <div className="mt-3 max-h-[58vh] space-y-1 overflow-y-auto pr-1">
              {list.map((c) => {
                const active = c.id === selectedId;
                const type = overrides[c.id]?.type ?? holoTypeFor(c);
                const edited = !!overrides[c.id];
                return (
                  <button
                    key={c.id}
                    onClick={() => {
                      setSelectedId(c.id);
                      setMsg(null);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                      active
                        ? "border-iris/60 bg-iris/15"
                        : "border-transparent hover:border-edge hover:bg-white/5"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-bone">{c.name}</span>
                      <span className="block truncate font-mono text-[10px] uppercase tracking-wider text-mute">
                        {c.rarity || "-"} · {c.subType || "-"}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {edited && <span className="h-1.5 w-1.5 rounded-full bg-iris2" title="has override" />}
                      <span className="rounded-md border border-edge px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-wider text-mute">
                        {type}
                      </span>
                    </span>
                  </button>
                );
              })}
              {list.length === 0 && (
                <p className="px-2 py-6 text-center text-sm text-mute">no matches</p>
              )}
            </div>
          </section>

          {/* editor */}
          <section className="rounded-2xl border border-edge bg-panel/60 p-5">
            {!selected ? (
              <div className="flex h-full min-h-[40vh] items-center justify-center text-center text-sm text-mute">
                pick a card to set its foil
              </div>
            ) : (
              <div className="flex flex-col gap-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl font-semibold">{selected.name}</h2>
                    <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-mute">
                      {selected.rarity} · {selected.subType || "-"} · {selected.id}
                    </p>
                  </div>
                  {overrides[selected.id] && (
                    <button
                      onClick={() => resetCard(selected.id)}
                      className="shrink-0 rounded-lg border border-edge px-2.5 py-1 font-mono text-[9px] uppercase tracking-wider text-mute transition-colors hover:border-psa/50 hover:text-psa"
                    >
                      reset
                    </button>
                  )}
                </div>

                {/* type selector */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {TYPES.map((t) => (
                    <button
                      key={t.value}
                      onClick={() => setType(selected.id, t.value)}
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
                      src={selected.image}
                      alt={selected.name}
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

                  {showRect && (
                    <div className="mt-3 grid w-full max-w-[320px] grid-cols-4 gap-2">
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
                              setWindow(selected.id, {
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
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
