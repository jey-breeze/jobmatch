/**
 * Job titles read off a résumé, cleaned before they become target titles.
 *
 * Onboarding offers the résumé's titles as the user's target titles, and the
 * nightly scoring searches job titles with them. A résumé line like "Project
 * Manager 12/2014 – 08/2016" or "Certificate of Achievement: Course
 * "JavaScript Specialist"" went through whole (an account on 2026-11-07), so
 * its target titles matched nothing. This strips dates and drops lines that
 * aren't job titles at all.
 */

const MONTH =
  '\\b(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?';
/** One date: 12/2014, 2014, Jan 2014, January 2014, 2014-03. */
const DATE = `(?:\\d{1,2}[/.]\\d{2,4}|${MONTH}\\s*\\d{4}|\\d{4}(?:[/.-]\\d{1,2})?)`;
const END = `(?:${DATE}|present|current|now|today)`;
const RANGE = new RegExp(`\\(?\\s*${DATE}\\s*(?:[-\\u2013\\u2014~]|to|until)\\s*${END}\\s*\\)?`, 'gi');
const LONE_DATE = new RegExp(`\\(?\\s*(?:since\\s+)?${DATE}\\s*\\)?`, 'gi');

/** Lines that describe a credential, a course or an award, not a job. */
const NOT_A_TITLE =
  /\b(certificate|certification of|coursework|diploma|bachelor'?s?|master'?s (?:degree|of)|gpa|dean'?s list)\b|\bcourses?\s*[:"\u201c]|^\s*(course|award|honou?rs|degree)\b/i;

const MAX_TITLE_LENGTH = 80;

/** One title without its dates, or null when the line isn't a job title. */
export function cleanResumeTitle(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  if (NOT_A_TITLE.test(raw)) return null;
  const cleaned = raw
    .replace(RANGE, ' ')
    .replace(LONE_DATE, ' ')
    .replace(/["\u201c\u201d]/g, '')
    .replace(/\s+/g, ' ')
    // Separators left dangling once the dates are gone: "Manager, " or "Manager |".
    .replace(/^[\s,;:|\u00b7\u2022\-\u2013\u2014]+|[\s,;:|\u00b7\u2022\-\u2013\u2014(]+$/g, '')
    .trim();
  if (!/[a-z]/i.test(cleaned)) return null;
  if (cleaned.length > MAX_TITLE_LENGTH) return null;
  return cleaned;
}

/** Every title cleaned, in order, without the ones that aren't titles and without repeats. */
export function cleanResumeTitles(titles: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of titles) {
    const title = cleanResumeTitle(raw);
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(title);
  }
  return out;
}
