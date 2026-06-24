import raw from "@/data/cards.json";
import type { GradedCard } from "./types";

// baked at build time by scripts/prepare-collection.mjs (graded-only, sorted
// highest-grade-first, no dollar values included).
export const cards = raw as GradedCard[];

export type Facet = { name: string; count: number };

export type VaultStats = {
  count: number;
  topGradeCount: number; // gem-rate slabs (PSA 10 / CGC 10)
  setCount: number;
  companies: Facet[];
  franchises: Facet[];
  languages: Facet[];
};

function tally(list: GradedCard[], key: (c: GradedCard) => string): Facet[] {
  const by = new Map<string, number>();
  for (const c of list) {
    const k = key(c);
    if (!k) continue;
    by.set(k, (by.get(k) ?? 0) + 1);
  }
  return [...by.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
}

export function getStats(list: GradedCard[] = cards): VaultStats {
  const topGradeCount = list.filter((c) => c.gradeNumber === "10").length;
  const sets = new Set(list.map((c) => c.set));
  return {
    count: list.length,
    topGradeCount,
    setCount: sets.size,
    companies: tally(list, (c) => c.company),
    franchises: tally(list, (c) => c.franchise),
    languages: tally(list, (c) => c.language),
  };
}

// distinct companies present, for filter chips (most common first).
export function companyList(list: GradedCard[] = cards): string[] {
  return getStats(list).companies.map((c) => c.name);
}
