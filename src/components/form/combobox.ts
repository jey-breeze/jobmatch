/**
 * Pure matching for the field combobox. No DOM, so the ranking and the
 * keyboard arithmetic are testable directly.
 */

export interface ComboOption {
  value: string;
  label: string;
}

/**
 * Options matching a query, best first, excluding ones already used.
 *
 * Ranked rather than filtered: a prefix hit beats a hit in the middle of a
 * word, so typing "op" offers "operations" before "program management". Both
 * still appear, because the second is a legitimate thing to be looking for.
 */
export function matchOptions(
  options: readonly ComboOption[],
  query: string,
  used: readonly string[],
): ComboOption[] {
  const usedSet = new Set(used);
  const available = options.filter((o) => !usedSet.has(o.value));
  const q = query.trim().toLowerCase();
  if (q === '') return available;

  return available
    .map((option) => {
      const label = option.label.toLowerCase();
      const index = label.indexOf(q);
      if (index === -1) return null;
      // Prefix of the whole label ranks above prefix of a later word, which
      // ranks above a match inside a word.
      const rank = index === 0 ? 0 : label[index - 1] === ' ' || label[index - 1] === '/' ? 1 : 2;
      return { option, rank, index };
    })
    .filter((m): m is { option: ComboOption; rank: number; index: number } => m !== null)
    .sort((a, b) => a.rank - b.rank || a.index - b.index || a.option.label.localeCompare(b.option.label))
    .map((m) => m.option);
}

/**
 * Where the highlight lands after an arrow key.
 *
 * Wraps at both ends: a list this short is faster to reach by wrapping than by
 * holding a key against a stop, and wrapping is what a native select does.
 */
export function nextHighlight(current: number, count: number, delta: number): number {
  if (count === 0) return -1;
  if (current === -1) return delta > 0 ? 0 : count - 1;
  return (current + delta + count) % count;
}
