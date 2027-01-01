import type { College } from "./college.ts";

const collator = new Intl.Collator("en-US", { sensitivity: "base" });

/** College order from highest to lowest earnings; colleges without earnings go last. */
export function sortByEarnings<T extends College>(
  colleges: readonly T[],
  earnings: (c: T) => number | null = c => c.earnings4yr,
): T[] {
  return [...colleges].sort((a, b) => {
    const av = earnings(a), bv = earnings(b);
    if (av === null && bv !== null) return 1;
    if (av !== null && bv === null) return -1;
    if (av !== null && bv !== null && av !== bv) return bv - av;
    return collator.compare(a.displayName, b.displayName) || a.id - b.id;
  });
}

export function earningsRanks<T extends College>(
  colleges: readonly T[],
  earnings: (c: T) => number | null = c => c.earnings4yr,
): Map<number, number | null> {
  const ranks = new Map<number, number | null>();
  let rank = 0;
  for (const c of sortByEarnings(colleges, earnings)) {
    ranks.set(c.id, earnings(c) === null ? null : ++rank);
  }
  return ranks;
}
