"use client";

import {
  memo,
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { paneClass } from "./AdminShell";

export type PickerBadge = { text: string; tone?: "mute" | "iris" | "cyan" };

// rows are plain data (not render props) so the memoized row can bail out of
// every re-render the panel does while you type a password or drag a handle.
export type PickerItem = {
  id: string;
  title: string;
  subtitle: string;
  thumb?: string;
  badges?: PickerBadge[];
  marked?: boolean;
};

const TONE: Record<NonNullable<PickerBadge["tone"]>, string> = {
  mute: "border-edge text-mute",
  iris: "border-iris/40 bg-iris/10 text-iris",
  cyan: "border-iris2/40 bg-iris2/10 text-iris2",
};

const Row = memo(function Row({
  item,
  active,
  onSelect,
}: {
  item: PickerItem;
  active: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      data-picker-id={item.id}
      onClick={() => onSelect(item.id)}
      // skips layout/paint for the rows scrolled out of view.
      style={{ contentVisibility: "auto", containIntrinsicSize: "0 56px" }}
      className={`flex w-full items-center gap-3 rounded-lg border px-2.5 py-2 text-left transition-colors ${
        active
          ? "border-iris/60 bg-iris/15"
          : "border-transparent hover:border-edge hover:bg-white/5"
      }`}
    >
      {item.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.thumb}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-11 w-8 shrink-0 rounded-[3px] bg-void/60 object-cover"
        />
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-bone">{item.title}</span>
        <span className="block truncate font-mono text-[10px] uppercase tracking-wider text-mute">
          {item.subtitle || "—"}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {item.marked && (
          <span className="h-1.5 w-1.5 rounded-full bg-iris2" title="has an override" />
        )}
        {item.badges?.map((b) => (
          <span
            key={b.text}
            className={`rounded-md border px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-wider ${
              TONE[b.tone ?? "mute"]
            }`}
          >
            {b.text}
          </span>
        ))}
      </span>
    </button>
  );
});

export default function ItemPicker({
  items,
  selectedId,
  onSelect,
  query,
  onQuery,
  placeholder = "Search…",
  above,
  toolbar,
  emptyLabel = "no matches",
}: {
  items: PickerItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  query: string;
  onQuery: (v: string) => void;
  placeholder?: string;
  above?: ReactNode;
  toolbar?: ReactNode;
  emptyLabel?: string;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // "/" focuses the search from anywhere that isn't already a field.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    listRef.current
      ?.querySelector(`[data-picker-id="${CSS.escape(selectedId)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  function onSearchKey(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (!items.length) return;
    const at = items.findIndex((it) => it.id === selectedId);
    if (at === -1) return onSelect(items[0].id);
    const next = e.key === "ArrowDown" ? Math.min(items.length - 1, at + 1) : Math.max(0, at - 1);
    onSelect(items[next].id);
  }

  return (
    <section className={paneClass}>
      <div className="shrink-0 space-y-2 border-b border-edge/60 p-3">
        {above}
        <div className="relative">
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder={placeholder}
            aria-label={placeholder}
            spellCheck={false}
            className="w-full rounded-lg border border-edge bg-ink px-3 py-2 pr-9 text-sm text-bone outline-none transition-colors placeholder:text-mute/50 focus:border-iris"
          />
          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-edge px-1.5 py-0.5 font-mono text-[9px] text-mute">
            /
          </span>
        </div>
        {toolbar}
      </div>

      <div
        ref={listRef}
        className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2 max-lg:max-h-[46vh]"
      >
        {items.map((it) => (
          <Row key={it.id} item={it} active={it.id === selectedId} onSelect={onSelect} />
        ))}
        {items.length === 0 && (
          <p className="px-2 py-8 text-center text-sm text-mute">{emptyLabel}</p>
        )}
      </div>

      <div className="shrink-0 border-t border-edge/60 px-3 py-2 font-mono text-[9px] uppercase tracking-[0.18em] text-mute">
        {items.length} shown · ↑↓ to move
      </div>
    </section>
  );
}
