"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import Wordmark from "../Wordmark";

const PW_KEY = "inventory-admin-pw";

export const inputClass =
  "w-full rounded-lg border border-edge bg-ink px-3 py-2 text-sm text-bone outline-none transition-colors placeholder:text-mute/50 focus:border-iris";

export const paneClass =
  "flex min-h-0 flex-col rounded-2xl border border-edge bg-panel/60 lg:overflow-hidden";

// the shared admin password, kept per-tab so a reload doesn't make you retype it.
export function useAdminPassword() {
  const [pw, setPw] = useState("");
  useEffect(() => {
    const saved = sessionStorage.getItem(PW_KEY);
    if (saved) setPw(saved);
  }, []);
  useEffect(() => {
    if (pw) sessionStorage.setItem(PW_KEY, pw);
    else sessionStorage.removeItem(PW_KEY);
  }, [pw]);
  return { pw, setPw };
}

const TABS = [
  { href: "/admin", key: "collectibles", label: "collectibles" },
  { href: "/admin/holo", key: "holo", label: "holo" },
] as const;

export function AdminShell({
  tab,
  subtitle,
  pw,
  onPw,
  actions,
  children,
}: {
  tab: "collectibles" | "holo";
  subtitle: string;
  pw: string;
  onPw: (v: string) => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-void text-bone">
      <header className="z-20 shrink-0 border-b border-edge/70 bg-ink/70 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-5 gap-y-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold leading-none tracking-tight">
              <Wordmark />
              <span className="text-mute"> · admin</span>
            </h1>
            <p className="mt-1 truncate font-mono text-[9px] uppercase tracking-[0.2em] text-mute">
              {subtitle}
            </p>
          </div>

          <nav className="flex items-center gap-1 rounded-xl border border-edge bg-panel/70 p-1">
            {TABS.map((t) => (
              <Link
                key={t.key}
                href={t.href}
                className={`rounded-lg px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors ${
                  tab === t.key ? "bg-iris text-void" : "text-mute hover:text-bone"
                }`}
              >
                {t.label}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex flex-wrap items-center gap-3">
            {actions}
            <input
              type="password"
              value={pw}
              onChange={(e) => onPw(e.target.value)}
              placeholder="password"
              aria-label="Admin password"
              autoComplete="current-password"
              className={`w-36 rounded-lg border bg-ink px-3 py-2 font-mono text-xs text-bone outline-none transition-colors placeholder:text-mute/50 focus:border-iris ${
                pw ? "border-iris2/40" : "border-edge"
              }`}
            />
            <Link
              href="/"
              className="font-mono text-[10px] uppercase tracking-[0.16em] text-mute underline-offset-4 transition-colors hover:text-bone hover:underline"
            >
              &larr; vault
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto grid min-h-0 w-full max-w-[1600px] flex-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)] lg:overflow-hidden lg:p-5">
        {children}
      </div>
    </main>
  );
}

export function StatusNote({ kind, children }: { kind: "ok" | "err"; children: ReactNode }) {
  return (
    <p
      className={`rounded-lg border px-3 py-2 text-sm ${
        kind === "ok"
          ? "border-iris2/40 bg-iris2/10 text-iris2"
          : "border-psa/50 bg-psa/10 text-psa"
      }`}
    >
      {children}
    </p>
  );
}
