/**
 * Pure rules for a chip list. Named `chip-rules` rather than `chipbox` because
 * a `chipbox.ts` beside `Chipbox.tsx` differs only in casing, which resolves
 * to whichever the case-insensitive filesystem feels like. `CompanyMark.ts`
 * shadowed `CompanyMark.tsx` here once already.
 * Kept out of the component so the awkward parts
 * (duplicates, whitespace, the cap) are testable without a DOM.
 */

export interface ChipAddResult {
  values: string[];
  /** Why nothing was added, when nothing was. */
  rejected: 'empty' | 'duplicate' | 'at-cap' | null;
}

/**
 * Adds one value.
 *
 * Duplicates are compared case-insensitively and trimmed: someone typing
 * "excel" when "Excel" is already there means the same skill, and two chips
 * that read the same are a bug on screen even if the strings differ. The first
 * spelling wins, because it is the one already displayed.
 */
export function addChip(values: string[], raw: string, max: number): ChipAddResult {
  const value = raw.trim().replace(/\s+/g, ' ');
  if (value === '') return { values, rejected: 'empty' };
  if (values.length >= max) return { values, rejected: 'at-cap' };

  const key = value.toLowerCase();
  if (values.some((v) => v.trim().toLowerCase() === key)) {
    return { values, rejected: 'duplicate' };
  }
  return { values: [...values, value], rejected: null };
}

export function removeChip(values: string[], index: number): string[] {
  return values.filter((_, i) => i !== index);
}

/**
 * The hint under a chipbox.
 *
 * Goes amber at the cap because that is the only state where the box stops
 * accepting input, and a silently inert field is the thing to avoid. Below the
 * cap the hint carries the caller's own explanation instead of a count nobody
 * needs.
 */
export function chipHint(
  count: number,
  max: number,
  atCapNoun: string,
): { text: string; tone: 'muted' | 'warn' } {
  if (count >= max) {
    return { text: `${max} of ${max} — remove one to add another`, tone: 'warn' };
  }
  return { text: `${count} of ${max} · ${atCapNoun}`, tone: 'muted' };
}
