import type { ResumeSignal } from '@/lib/types';

/**
 * Turns a parsed résumé into the rows screen 02 threads in one at a time.
 *
 * Every row is derived from something actually extracted — a row with no
 * backing data is dropped rather than shown empty. The screen's whole promise
 * is "here is what we read", so inventing a row would undermine the
 * confirmation step that follows it.
 */

export interface FoundRow {
  /** What we read, as shown. */
  value: string;
  /** Where in the résumé it came from — the right-aligned label. */
  provenance: string;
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

export function foundRows(signal: ResumeSignal): FoundRow[] {
  const rows: FoundRow[] = [];

  // Years, qualified by field when we know it: "8 years · Healthcare".
  if (signal.years_experience !== null) {
    const field = signal.industries[0];
    rows.push({
      value: field
        ? `${signal.years_experience} years · ${field}`
        : `${signal.years_experience} years of experience`,
      provenance: 'from experience',
    });
  }

  // The title arc. Two titles read as a progression; one reads as a level.
  if (signal.titles.length >= 2) {
    rows.push({
      value: `${signal.titles[0]} → ${signal.titles[1]}`,
      provenance: 'from titles',
    });
  } else if (signal.titles.length === 1) {
    rows.push({ value: signal.titles[0], provenance: 'from titles' });
  } else if (signal.seniority) {
    rows.push({
      value: `${SENIORITY_LABELS[signal.seniority] ?? signal.seniority} level`,
      provenance: 'from titles',
    });
  }

  if (signal.industries.length > 0) {
    rows.push({
      value: signal.industries.slice(0, 3).join(' & '),
      provenance: 'from employers',
    });
  }

  if (signal.location) {
    rows.push({ value: signal.location, provenance: 'from your header' });
  }

  if (signal.skills.length > 0) {
    rows.push({
      value: `${signal.skills.length} ${signal.skills.length === 1 ? 'skill' : 'skills'}`,
      provenance: 'from skills',
    });
  }

  return rows;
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
