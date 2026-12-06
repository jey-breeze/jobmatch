/**
 * Keeps a parsed location only when the resume's header actually states one.
 *
 * The model reliably finds *a* city on a resume. Left to itself it will find
 * one in the work history — a past employer's office — and report it as where
 * the candidate lives. That is worse than returning nothing: an invented city
 * silently filters the user's job search to the wrong part of the country,
 * with nothing on screen to say it happened. Prompting alone did not hold; at
 * temperature 1 the same file yielded two different cities on a resume whose
 * header has no location at all.
 *
 * So the model still reads the location — it handles the messy formats — and
 * this decides whether to believe it, by checking the claim against the top of
 * the document. Provenance, not extraction.
 */

/** How many lines count as "the header", at most. */
const HEADER_LINES = 5;

/**
 * Lines that end the header wherever they appear. A five-line budget is not a
 * safe bound on its own: on a resume with a terse contact block, line four is
 * already the first job — "Program Manager, Acme Health — Portland, OR" — and
 * the window would readmit the exact work-history city this check exists to
 * reject. Whichever comes first wins.
 */
const SECTION_HEADINGS = new Set([
  'experience',
  'work experience',
  'professional experience',
  'employment',
  'employment history',
  'education',
  'skills',
  'technical skills',
  'summary',
  'professional summary',
  'profile',
  'objective',
  'projects',
  'certifications',
  'awards',
  'publications',
]);

/**
 * Matched against the line's first cell, never a prefix.
 *
 * "First cell" because table-style resumes put the heading and its content on
 * one line: this check missed `Education\tUNIVERSITY OF SAN FRANCISCO\tSan
 * Francisco, CA`, which let the window reach a university's city and would
 * have credited it as the candidate's address — the same class of error the
 * module exists to stop, one row further down. Cells are split on a tab or a
 * run of spaces, both of which survive DOCX and PDF text extraction.
 *
 * Whole-cell, not prefix: a summary opening "Experienced and passionate…" is
 * prose, not the Experience heading.
 */
function isSectionHeading(line: string): boolean {
  const firstCell = line.split(/\t|\s{2,}/)[0] ?? line;
  const bare = firstCell
    .replace(/[:•\-–—_*]+$/, '')
    .replace(/^[:•\-–—_*]+/, '')
    .trim()
    .toLowerCase();
  return SECTION_HEADINGS.has(bare);
}

/**
 * Blank lines do not count. DOCX extraction pads generously — the resume that
 * prompted this has four consecutive empty lines between the contact block and
 * the summary — so counting raw lines would spend the whole budget on
 * whitespace and reject headers that are plainly at the top.
 */
export function headerWindow(text: string, lines = HEADER_LINES): string {
  const kept: string[] = [];

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0) continue;
    if (isSectionHeading(line)) break;
    kept.push(line);
    if (kept.length === lines) break;
  }

  return kept.join('\n');
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns the location if the header supports it, otherwise null.
 *
 * Matching is on the city — the part before the first comma — because the
 * model normalizes the rest: a header reading "Portland, Oregon" comes back as
 * "Portland, OR", and rejecting that would throw away a correct answer over
 * formatting. When the model returns a bare region ("Oregon", "Remote") the
 * whole string has to appear.
 *
 * Known limitation: a candidate named Austin whose header says "Austin Miller"
 * would support a location of "Austin, TX". Living with it — the check is
 * about provenance, and the alternative failure it replaces (a city lifted
 * from a job three roles ago) is both more common and further from the truth.
 */
export function locationFromHeader(text: string, location: string | null): string | null {
  if (!location) return null;

  const trimmed = location.trim();
  if (trimmed.length === 0) return null;

  const header = normalize(headerWindow(text));
  if (header.length === 0) return null;

  const city = normalize(trimmed.split(',')[0]);
  if (city.length === 0) return null;

  return header.includes(city) ? trimmed : null;
}
