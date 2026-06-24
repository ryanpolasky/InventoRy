"use client";

import { useCallback, useDeferredValue, useMemo, useState } from "react";
import type { GradedCard } from "@/lib/types";
import type { VaultStats } from "@/lib/cards";
import CardTile from "./CardTile";
import InspectModal from "./InspectModal";
import Wordmark from "./Wordmark";

type SortKey = "value" | "grade" | "name" | "set";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "value", label: "Most valuable" },
  { key: "grade", label: "Grade high to low" },
  { key: "name", label: "Name A to Z" },
  { key: "set", label: "Set A to Z" },
];

function gradeRank(c: GradedCard): number {
  const n = Number.parseFloat(c.gradeNumber);
  return Number.isFinite(n) ? n : -1;
}

export default function Gallery({
  cards,
  stats,
}: {
  cards: GradedCard[];
  stats: VaultStats;
}) {
  const [query, setQuery] = useState("");
  const [company, setCompany] = useState<string>("ALL");
  const [franchise, setFranchise] = useState<string>("ALL");
  const [lang, setLang] = useState<string>("ALL");
  const [sort, setSort] = useState<SortKey>("value");
  const [selected, setSelected] = useState<{ id: string; rect: DOMRect } | null>(
    null,
  );
  const deferredQuery = useDeferredValue(query);
  const deferredCompany = useDeferredValue(company);
  const deferredFranchise = useDeferredValue(franchise);
  const deferredLang = useDeferredValue(lang);
  const deferredSort = useDeferredValue(sort);
  const handleSelect = useCallback((id: string, rect: DOMRect) => {
    setSelected({ id, rect });
  }, []);
  const resetAll = useCallback(() => {
    setQuery("");
    setCompany("ALL");
    setFranchise("ALL");
    setLang("ALL");
  }, []);

  const companies = useMemo(
    () => ["ALL", ...stats.companies.map((c) => c.name)],
    [stats.companies],
  );
  const franchises = useMemo(
    () => ["ALL", ...stats.franchises.map((f) => f.name)],
    [stats.franchises],
  );
  const languages = useMemo(
    () => ["ALL", ...stats.languages.map((l) => l.name)],
    [stats.languages],
  );

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    let list = cards.filter((c) => {
      if (deferredCompany !== "ALL" && c.company !== deferredCompany) return false;
      if (deferredFranchise !== "ALL" && c.franchise !== deferredFranchise) return false;
      if (deferredLang !== "ALL" && c.language !== deferredLang) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.set.toLowerCase().includes(q) ||
        c.rarity.toLowerCase().includes(q) ||
        c.gradeLabel.toLowerCase().includes(q) ||
        c.number.toLowerCase().includes(q) ||
        c.franchise.toLowerCase().includes(q) ||
        c.language.toLowerCase().includes(q) ||
        c.langCode.toLowerCase().includes(q)
      );
    });
    list = [...list].sort((a, b) => {
      switch (deferredSort) {
        case "name":
          return a.name.localeCompare(b.name);
        case "set":
          return a.set.localeCompare(b.set) || a.valueRank - b.valueRank;
        case "grade":
          return gradeRank(b) - gradeRank(a) || a.valueRank - b.valueRank;
        case "value":
        default:
          return a.valueRank - b.valueRank;
      }
    });
    return list;
  }, [cards, deferredQuery, deferredCompany, deferredFranchise, deferredLang, deferredSort]);

  // when the grid shows only comics, drop the bento (2x2) sizing so they render
  // at the normal 1x1 tile size; the bento only earns its keep in a mixed grid
  // where a comic slab needs to read as ~2x a card.
  const comicsOnly = useMemo(
    () => filtered.length > 0 && filtered.every((c) => c.itemType === "comic"),
    [filtered],
  );

  const selectedIndex = selected
    ? filtered.findIndex((c) => c.id === selected.id)
    : -1;
  const selectedCard = selectedIndex >= 0 ? filtered[selectedIndex] : null;
  const anyActive =
    query.trim() !== "" || company !== "ALL" || franchise !== "ALL" || lang !== "ALL";

  return (
    <main className="relative min-h-screen w-full">
      {/* ── masthead: cinematic hero ─────────────── */}
      <header className="relative mx-auto max-w-[1600px] px-5 pb-10 pt-20 sm:px-12 sm:pb-16 sm:pt-28">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
          <div className="anim-rise">
            <h1 className="font-display text-[clamp(2.75rem,8vw,7rem)] font-extrabold leading-[0.85] tracking-[-0.03em] text-bone">
              <Wordmark />
            </h1>
            <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.28em] text-mute sm:text-xs">
              ryan&apos;s graded collectibles
            </p>
          </div>
          <div className="anim-rise flex flex-wrap gap-3 [animation-delay:120ms]">
            <Stat n={stats.count} label="slabs" />
            <Stat n={stats.setCount} label="sets" />
            <Stat n={stats.topGradeCount} label="gem 10s" />
            <Stat n={stats.companies.length} label="graders" />
          </div>
        </div>
      </header>

      <div className="h-6 sm:h-8" />

      {/* ── controls (sticky glass bar) ────────────────────────────────────── */}
      <div className="sticky top-4 z-30 mx-auto max-w-[1600px] px-4 sm:px-8">
        <div className="relative overflow-hidden rounded-[1.75rem] border border-white/10 bg-panel/90 shadow-[0_24px_64px_-16px_rgba(3,3,7,0.85)] backdrop-blur-2xl before:absolute before:inset-0 before:-z-10 before:bg-gradient-to-b before:from-white/5 before:to-transparent">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-3 p-3 sm:p-3.5">
            <Search value={query} onChange={setQuery} />

            {/* franchise - the primary filter. one horizontally-scrollable rail of
                tabs (only the active one is "filled") instead of a wall of equal-
                weight pills, so it stays a tidy single line that never wraps. */}
            <div className="order-last w-full min-w-0 sm:order-none sm:w-auto sm:flex-1">
              <FranchiseRail items={franchises} value={franchise} onChange={setFranchise} />
            </div>

            {/* secondary facets collapse into compact dropdowns + the sort menu. */}
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              <Dropdown
                ariaLabel="Filter by grader"
                value={company}
                active={company !== "ALL"}
                onChange={setCompany}
                options={companies.map((c) => ({
                  value: c,
                  label: c === "ALL" ? "All graders" : c,
                }))}
              />
              {languages.length > 2 && (
                <Dropdown
                  ariaLabel="Filter by language"
                  value={lang}
                  active={lang !== "ALL"}
                  onChange={setLang}
                  options={languages.map((l) => ({
                    value: l,
                    label: l === "ALL" ? "All languages" : l,
                  }))}
                />
              )}
              <Dropdown
                ariaLabel="Sort"
                value={sort}
                onChange={(v) => setSort(v as SortKey)}
                options={SORTS.map((s) => ({ value: s.key, label: s.label }))}
              />
              {anyActive && (
                <button
                  type="button"
                  onClick={resetAll}
                  aria-label="Clear all filters"
                  title="Clear all filters"
                  className="grid h-[34px] w-[34px] place-items-center rounded-xl border border-white/10 bg-white/5 text-mute transition-colors hover:border-psa/40 hover:bg-psa/10 hover:text-bone"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M6 6l12 12M18 6L6 18"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              )}
              <span className="hidden whitespace-nowrap pl-1 font-mono text-[9px] uppercase tracking-[0.2em] tabular-nums text-mute/60 xl:inline">
                {filtered.length}
                <span className="text-mute/35"> / {stats.count}</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ── grid ─────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-[1600px] px-5 py-12 sm:px-12 sm:py-20">
        {filtered.length === 0 ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center text-center">
            <p className="font-display text-4xl font-bold text-bone">no slabs here</p>
            <p className="mt-2 text-sm text-mute">
              nothing matches{" "}
              <span className="text-bone">&ldquo;{query}&rdquo;</span> - try
              something else.
            </p>
          </div>
        ) : (
          <div className="grid grid-flow-row-dense grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {filtered.map((card, i) => (
              <CardTile
                key={card.id}
                card={card}
                index={i}
                bento={!comicsOnly}
                onSelect={handleSelect}
              />
            ))}
          </div>
        )}
      </section>

      {/* ── footer ───────────────────────────────────────────────── */}
      <footer className="mx-auto max-w-[1600px] px-5 pb-16 sm:px-12">
        <div className="mb-6 h-px w-full bg-white/10" />
        <p className="font-mono text-[9px] uppercase leading-relaxed tracking-[0.2em] text-mute/60">
          {stats.count} slabs · click one to spin it
        </p>
      </footer>

      <InspectModal
        card={selectedCard}
        originRect={selected?.rect ?? null}
        hasPrev={selectedIndex > 0}
        hasNext={selectedIndex >= 0 && selectedIndex < filtered.length - 1}
        onClose={() => setSelected(null)}
        onPrev={() =>
          selectedIndex > 0 &&
          setSelected((s) =>
            s ? { ...s, id: filtered[selectedIndex - 1].id } : s,
          )
        }
        onNext={() =>
          selectedIndex >= 0 &&
          selectedIndex < filtered.length - 1 &&
          setSelected((s) =>
            s ? { ...s, id: filtered[selectedIndex + 1].id } : s,
          )
        }
      />
    </main>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <span className="group relative inline-flex items-baseline gap-2 overflow-hidden rounded-[1.25rem] border border-white/10 bg-white/5 px-4 py-2 shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)] backdrop-blur-md transition-all hover:bg-white/10">
      <span className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,rgba(103,232,249,0.15),transparent_70%)] opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
      <span className="font-display text-lg font-bold leading-none text-bone">
        {n}
      </span>
      <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-mute/80">
        {label}
      </span>
    </span>
  );
}

// the primary filter: a single scrollable rail of franchise tabs. only the
// active tab is "filled" - inactive ones read as plain text - so a long list
// stays calm instead of becoming a wall of equal-weight boxes.
function FranchiseRail({
  items,
  value,
  onChange,
}: {
  items: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Filter by franchise"
      className="flex items-center gap-1 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {items.map((f) => {
        const active = value === f;
        return (
          <button
            key={f}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(active && f !== "ALL" ? "ALL" : f)}
            className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] transition-all duration-300 ${
              active
                ? "bg-iris/20 text-iris2 shadow-[0_0_14px_rgba(139,123,255,0.22)]"
                : "text-mute/70 hover:bg-white/5 hover:text-bone"
            }`}
          >
            {f === "ALL" ? "All" : f}
          </button>
        );
      })}
    </div>
  );
}

// compact, self-describing dropdown for the secondary facets (grader, language)
// and the sort menu. accents itself when it's actively narrowing the grid.
function Dropdown({
  value,
  onChange,
  options,
  active,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  active?: boolean;
  ariaLabel: string;
}) {
  return (
    <div className="relative">
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`cursor-pointer appearance-none rounded-xl border py-2 pl-3.5 pr-8 font-mono text-[10px] uppercase tracking-[0.14em] outline-none transition-colors ${
          active
            ? "border-iris/50 bg-iris/15 text-iris2 shadow-[0_0_12px_rgba(139,123,255,0.18)]"
            : "border-white/10 bg-white/5 text-bone/80 hover:bg-white/10 hover:text-bone"
        }`}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-ink text-bone">
            {o.label}
          </option>
        ))}
      </select>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[8px] ${
          active ? "text-iris2" : "text-mute/80"
        }`}
      >
        ▾
      </span>
    </div>
  );
}

function Search({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="group relative flex items-center gap-2 rounded-xl border border-white/5 bg-ink/50 px-3 py-2 shadow-inner transition-all focus-within:border-iris/50 focus-within:bg-ink/80 focus-within:shadow-[0_0_16px_rgba(139,123,255,0.15)]">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        className="text-mute transition-colors group-focus-within:text-iris"
      >
        <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
        <path d="m20 20-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search vault..."
        className="w-28 bg-transparent font-mono text-[10.5px] tracking-wide text-bone placeholder:uppercase placeholder:tracking-[0.1em] placeholder:text-mute/50 focus:w-40 focus:outline-none sm:w-40 sm:focus:w-56 transition-all duration-300"
        spellCheck={false}
      />
    </div>
  );
}
