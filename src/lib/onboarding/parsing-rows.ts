import type { ResumeSignal } from '@/lib/types';

/**
 * Turns a parsed résumé into the rows screen 02 threads in one at a time.
 *
 * Every value is derived from something actually extracted — nothing here is
 * inferred or invented. The screen's whole promise is "here is what we read",
 * and the confirmation step that follows depends on it.
 *
 * Two shapes, because the screen needs both:
 *
 *   `stageRows` returns exactly one slot per weaving stage, in stage order,
 *   with `value: null` where the résumé said nothing. Screen 02 needs the
 *   fixed-length version because each stage pill drops into its own slot — a
 *   compacted list would land "Squaring the Frame" on a skills row.
 *
 *   `foundRows` is the same data with the empty slots dropped, for anywhere
 *   that just wants what we found.
 */

export interface FoundRow {
  /** What we read, as shown. */
  value: string;
  /** Where in the résumé it came from — the right-aligned label. */
  provenance: string;
}

/** One slot per stage. `value` is null when the résumé did not say. */
export interface StageRow {
  value: string | null;
  provenance: string;
  /** Shown in place of the value when nothing was found. */
  missing: string;
}

const SENIORITY_LABELS: Record<string, string> = {
  intern: 'Intern',
  junior: 'Junior',
  mid: 'Mid',
  senior: 'Senior',
  staff: 'Staff',
  principal: 'Principal',
  director: 'Director',
  vp: 'VP',
  exec: 'Executive',
};

/**
 * One row per stage, in stage order. Index i belongs to WEAVE_STAGES[i] — the
 * two lists are parallel by contract, and `weave-stages.test.ts` asserts it.
 */
export function stageRows(signal: ResumeSignal): StageRow[] {
  // Years, qualified by field when we know it: "8 years · Healthcare".
  const field = signal.industries[0];
  const years =
    signal.years_experience === null
      ? null
      : field
        ? `${signal.years_experience} years · ${field}`
        : `${signal.years_experience} years of experience`;

  // The title arc. Two titles read as a progression; one reads as a level.
  let titles: string | null = null;
  if (signal.titles.length >= 2) titles = `${signal.titles[0]} → ${signal.titles[1]}`;
  else if (signal.titles.length === 1) titles = signal.titles[0];
  else if (signal.seniority)
    titles = `${SENIORITY_LABELS[signal.seniority] ?? signal.seniority} level`;

  return [
    { value: years, provenance: 'from experience', missing: 'no dates to measure' },
    { value: titles, provenance: 'from titles', missing: 'no titles found' },
    {
      value: signal.industries.length > 0 ? signal.industries.slice(0, 3).join(' & ') : null,
      provenance: 'from employers',
      missing: 'no industry to sort',
    },
    { value: signal.location, provenance: 'from your header', missing: 'no location in the header' },
    {
      value:
        signal.skills.length > 0
          ? `${signal.skills.length} ${signal.skills.length === 1 ? 'skill' : 'skills'}`
          : null,
      provenance: 'from skills',
      missing: 'no skills section',
    },
  ];
}

/** The same rows with the empty slots dropped. */
export function foundRows(signal: ResumeSignal): FoundRow[] {
  return stageRows(signal)
    .filter((r): r is StageRow & { value: string } => r.value !== null)
    .map(({ value, provenance }) => ({ value, provenance }));
}

const SPELLED = [
  'Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen', 'Twenty',
] as const;

/**
 * The display line, which adapts to what was extracted:
 *   "Eight years of work, being turned into a search."
 *
 * Falls back to a years-free phrasing rather than printing "null years" or
 * guessing a number — the sentence still works without it.
 */
export function parsingHeadline(years: number | null): string {
  if (years === null || years <= 0) {
    return 'Your experience, being turned into a search.';
  }
  const spelled = years <= 20 ? SPELLED[years] : String(years);
  return `${spelled} year${years === 1 ? '' : 's'} of work, being turned into a search.`;
}
