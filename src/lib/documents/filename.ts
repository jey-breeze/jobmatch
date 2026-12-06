/**
 * The file name of a tailored resume, shared by the browser extension and the
 * Resume Studio so both hand out the same name:
 *
 *   JesseBriggsNSept26.docx
 *
 * The name on the resume, each word capitalized and run together; the
 * company's initials (Nike -> N, Anduril Industries -> AI), legal endings
 * like Inc or LLC left out; the month it was made, abbreviated; and the
 * year's last two digits. ASCII letters and digits only, so it survives every
 * upload form.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

/** Words that say what kind of company it is, not which. */
const LEGAL_ENDINGS = new Set([
  'inc', 'incorporated', 'llc', 'llp', 'lp', 'ltd', 'limited', 'co', 'corp', 'corporation',
  'company', 'plc', 'gmbh', 'ag', 'sa', 'bv', 'nv', 'pbc', 'pty', 'srl', 'the',
]);

/** Letters and digits only, accents folded (Zoë -> Zoe), split into words. */
function words(text: string | null | undefined): string[] {
  return (text ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

/** "jesse briggs" -> "JesseBriggs"; the rest of each word is kept as written (McDonald). */
export function nameForFile(name: string | null | undefined): string {
  return words(name)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('')
    .slice(0, 40);
}

/** "Anduril Industries, Inc." -> "AI"; "Nike" -> "N". */
export function companyInitials(company: string | null | undefined): string {
  const all = words(company);
  const meaningful = all.filter((w) => !LEGAL_ENDINGS.has(w.toLowerCase()));
  return (meaningful.length ? meaningful : all)
    .map((w) => w[0].toUpperCase())
    .join('')
    .slice(0, 6);
}

/**
 * "Sept26" for September 2026, in `timeZone` (the user's, so the evening of
 * Sep 30 in California isn't labelled October). Without one, or with one the
 * runtime doesn't know, it's the runtime's own zone.
 */
export function monthYear(date: Date, timeZone?: string): string {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone, month: 'numeric', year: '2-digit' }).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat('en-US', { month: 'numeric', year: '2-digit' }).formatToParts(date);
  }
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? '1');
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  return `${MONTHS[month - 1] ?? ''}${year}`;
}

export function tailoredResumeFilename(input: {
  name: string | null | undefined;
  company: string | null | undefined;
  format: 'pdf' | 'docx';
  date: Date;
  timeZone?: string;
}): string {
  const who = nameForFile(input.name) || 'Resume';
  return `${who}${companyInitials(input.company)}${monthYear(input.date, input.timeZone)}.${input.format}`;
}
