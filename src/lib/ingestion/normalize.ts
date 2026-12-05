/**
 * Shared normalization helpers used by every adapter and the runner.
 *
 * Nothing here talks to the network or a database — it's pure text/data
 * transforms, which is what makes it unit-testable without mocks.
 */

import { createHash } from 'node:crypto';
import type { IngestedJob, RemoteMode } from '@/lib/types';

// ---------------------------------------------------------------- text

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  copy: '©',
  reg: '®',
  trade: '™',
};

/** Decodes named + numeric HTML entities. Safe to call on plain text. */
function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+\d*);/g, (match, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    const key = body.toLowerCase();
    return key in NAMED_ENTITIES ? NAMED_ENTITIES[key] : match;
  });
}

/**
 * Collapses whitespace and strips HTML tags/entities from a description-ish
 * field. Some sources (Greenhouse) HTML-escape their HTML, so entities are
 * decoded before AND after tag stripping to unwrap that double-encoding.
 */
export function normalizeText(input: string | null | undefined): string {
  if (!input) return '';
  let text = input;
  text = decodeEntities(text);
  text = decodeEntities(text);
  text = text.replace(/<[^>]*>/g, ' ');
  text = decodeEntities(text);
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

// The matcher reads only the front of the description — ~6k chars for the
// heuristic skills/industry scan, ~4k for the LLM — and `jobs.raw` is gone, so
// there is no reason to store the full text. 8000 stays comfortably above what
// the matcher reads while leaving room for late-appearing deal-breaker phrases.
export const MAX_DESCRIPTION_CHARS = 8000;

/**
 * Caps a (already-normalized) description at MAX_DESCRIPTION_CHARS, never
 * between the two halves of a surrogate pair: cutting an emoji in half left a
 * lone surrogate, which isn't valid JSON, and the whole board's write was
 * refused (loopio, 2026-09-24).
 */
export function truncateDescription(text: string | null | undefined): string | null {
  if (!text) return null;
  if (text.length <= MAX_DESCRIPTION_CHARS) return text;
  const last = text.charCodeAt(MAX_DESCRIPTION_CHARS - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? MAX_DESCRIPTION_CHARS - 1 : MAX_DESCRIPTION_CHARS;
  return text.slice(0, end);
}

/**
 * Text as Postgres and JSON can carry it: drops NUL characters (Postgres text
 * refuses them) and lone surrogates, half an emoji that JSON can't encode.
 * Either one in a single posting fails the whole board's write, so every text
 * field is passed through this before it's stored.
 */
export function storableText(text: string): string {
  return text
    .replace(/\u0000/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}

// Sentence-level signatures for boilerplate that carries no matching signal.
// Deliberately high-precision — a sentence is dropped only on a clear hit, and
// none of these overlap the deal-breaker phrases the matcher scans for
// (on-call, travel, clearance, sponsorship), so stripping never removes signal.
const BOILERPLATE_PATTERNS: RegExp[] = [
  // Equal-opportunity / legal statements.
  /\bequal opportunity employer\b/i,
  /\baffirmative action employer\b/i,
  /\ball qualified applicants\b/i,
  /\bwithout regard to (?:race|color|religion|creed|sex|gender|sexual orientation|gender identity|national origin|ancestry|age|disability|veteran|marital|genetic)/i,
  /\bwe (?:do not|don't) discriminate\b/i,
  /\breasonable accommodation\b/i,
  /\bprotected veterans?\b/i,
  /\be-verify\b/i,
  /\bcommitted to (?:building |fostering |creating )?(?:a )?(?:diverse|inclusive)\b/i,
  // Application-instruction footers.
  /\bto apply,?\s+(?:please|click|submit|visit|send|use)\b/i,
  /\bplease (?:submit|send|apply|visit|click)\b/i,
  /\b(?:apply|application)s?\s+(?:now|today|online|via|through|here)\b/i,
  /\bsubmit your (?:resume|application|cv|cover letter)\b/i,
  /\bclick (?:here|below|the (?:link|button|apply))\b/i,
  // Generic benefits blurbs (comp/benefits are matched from structured fields).
  /\bcompetitive (?:salary|pay|compensation|benefits|package)\b/i,
  /\bcomprehensive (?:health|medical|benefits)\b/i,
  /\b401\(?k\)?\b/i,
  /\bunlimited (?:pto|vacation|time off)\b/i,
];

/** A sentence is boilerplate if it hits any signature above. */
function isBoilerplateSentence(sentence: string): boolean {
  return BOILERPLATE_PATTERNS.some((re) => re.test(sentence));
}

/**
 * Removes boilerplate sentences (EEO/legal statements, application-instruction
 * footers, generic benefits blurbs) from an already-normalized description.
 *
 * Runs on the single-line normalized text, so it splits on sentence boundaries
 * rather than paragraphs. Conservative by construction: it only drops sentences
 * that clearly match, and if that would remove more than ~55% of the text it
 * assumes the patterns over-matched and returns the input untouched.
 *
 * Call BEFORE truncation so real content isn't pushed past the cap by boilerplate.
 */
export function stripBoilerplate(text: string | null | undefined): string {
  if (!text) return '';
  const trimmed = text.trim();
  if (!trimmed) return '';

  // Split on sentence boundaries, keeping the punctuation with each sentence.
  const sentences = trimmed.split(/(?<=[.!?])\s+/);
  if (sentences.length <= 1) return trimmed; // nothing to safely excise

  const kept = sentences.filter((s) => !isBoilerplateSentence(s));
  const result = kept.join(' ').replace(/\s+/g, ' ').trim();

  // Safety valve: if we'd remove most of the description, our patterns very
  // likely over-matched — keep the original rather than gut it.
  if (result.length < trimmed.length * 0.45) return trimmed;
  return result;
}

// ---------------------------------------------------------------- remote mode

const NEGATED_REMOTE_RE =
  /\bnot\s+(?:a\s+|an\s+|fully\s+)?remote\b|\bno\s+remote\b|\bremote\s+(?:is\s+)?not\s+(?:available|permitted)\b/i;
const HYBRID_RE = /\bhybrid\b/i;
const REMOTE_RE = /\b(remote|work[\s-]?from[\s-]?home|wfh|anywhere|fully\s+distributed|100%\s*remote)\b/i;
const ONSITE_RE = /\b(on[\s-]?site|in[\s-]?office|in[\s-]?person|no\s+remote)\b/i;

/**
 * Infers remote/hybrid/onsite from freeform text (typically location + title
 * + description concatenated). Returns null when nothing is detectable
 * rather than guessing.
 */
export function inferRemoteMode(text: string | null | undefined): RemoteMode | null {
  if (!text) return null;
  if (HYBRID_RE.test(text)) return 'hybrid';
  if (NEGATED_REMOTE_RE.test(text)) return 'onsite';
  if (REMOTE_RE.test(text)) return 'remote';
  if (ONSITE_RE.test(text)) return 'onsite';
  return null;
}

// Descriptions are long and full of incidental mentions ("we also run hybrid
// teams", "our on-site gym"), so they need explicit, self-describing phrasing
// rather than the loose single-word patterns above.
const EXPLICIT_REMOTE_RE =
  /\b(?:fully|100%)\s*remote\b|\bremote[-\s]first\b|\bthis\s+(?:role|position|job)\s+is\s+(?:fully\s+)?remote\b|\bwork\s+from\s+anywhere\b/i;
const EXPLICIT_HYBRID_RE =
  /\bhybrid\s+(?:role|position|schedule|model|work|working|arrangement)\b|\b\d\s*days?\s+(?:per|a)\s+week\s+in\s+(?:the\s+)?office\b/i;
const EXPLICIT_ONSITE_RE =
  /\bon[-\s]?site\s+(?:only|required)\b|\bmust\s+(?:be|work)\s+(?:on[-\s]?site|in\s+(?:the\s+)?office)\b|\bno\s+remote\b|\bthis\s+(?:role|position)\s+is\s+(?:not\s+remote|on[-\s]?site)\b/i;

/**
 * Precedence-aware remote inference.
 *
 * Location and title are short, high-signal fields, so they are checked first
 * with the loose patterns. The description is only consulted when those say
 * nothing, and then only for explicit statements — otherwise a single passing
 * mention of "hybrid" anywhere in a long posting would misclassify the job,
 * which matters because remote fit is a heavily weighted scoring feature.
 */
export function inferRemoteModeFrom(parts: {
  location?: string | null;
  title?: string | null;
  description?: string | null;
}): RemoteMode | null {
  const primary = `${parts.location ?? ''} ${parts.title ?? ''}`.trim();
  const fromPrimary = inferRemoteMode(primary);
  if (fromPrimary) return fromPrimary;

  const description = parts.description?.slice(0, 2000) ?? '';
  if (!description) return null;

  if (EXPLICIT_HYBRID_RE.test(description)) return 'hybrid';
  if (EXPLICIT_ONSITE_RE.test(description)) return 'onsite';
  if (EXPLICIT_REMOTE_RE.test(description)) return 'remote';
  return null;
}

// ---------------------------------------------------------------- salary

export interface ParsedSalary {
  /** Annualized, so every comparison in the app works on one scale. */
  min: number | null;
  max: number | null;
  currency: string | null;
  /**
   * The period the POSTING stated. `min`/`max` are always annualized, but a job
   * advertised at "$18/hr" should be shown as $18/hr — displaying the $37,440
   * we derived puts a number in front of the candidate that no employer wrote,
   * and 2080 hours assumes full-time year-round, which a contract or part-time
   * role is not. Keeping the period lets the UI show what was actually said
   * while filters and scoring keep using the annualized figures.
   */
  period: SalaryUnit;
}

export type SalaryUnit = 'year' | 'month' | 'week' | 'day' | 'hour';

const EMPTY_SALARY: ParsedSalary = { min: null, max: null, currency: null, period: 'year' };

function annualize(value: number, unit: SalaryUnit): number {
  switch (unit) {
    case 'hour':
      return value * 2080;
    case 'day':
      return value * 260;
    case 'week':
      return value * 52;
    case 'month':
      return value * 12;
    case 'year':
    default:
      return value;
  }
}

function detectCurrency(text: string): string | null {
  if (text.includes('$')) return 'USD';
  if (text.includes('£')) return 'GBP';
  if (text.includes('€')) return 'EUR';
  const match = text.match(/\b(USD|GBP|EUR|CAD|AUD|INR|CHF|JPY|NZD)\b/i);
  return match ? match[1].toUpperCase() : null;
}

const NUMBER_TOKEN_RE = /(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*(k)?/gi;

/**
 * Parses a freeform salary string ("$120k - $150k", "$45/hr", "Competitive")
 * into annualized min/max figures. Returns nulls for anything it can't
 * confidently parse rather than guessing at a number.
 */
export function parseSalary(text: string | null | undefined, currencyHint?: string | null): ParsedSalary {
  if (!text) return EMPTY_SALARY;
  const trimmed = text.trim();
  if (!trimmed) return EMPTY_SALARY;

  const currency = detectCurrency(trimmed) ?? currencyHint ?? null;
  const isHourly = /\b(per\s*hour|\/\s*hr\b|\/\s*hour\b|hourly)\b/i.test(trimmed);
  const isMonthly = !isHourly && /\b(per\s*month|\/\s*mo\b|\/\s*month\b|monthly)\b/i.test(trimmed);
  const unit: SalaryUnit = isHourly ? 'hour' : isMonthly ? 'month' : 'year';

  const numbers: number[] = [];
  const re = new RegExp(NUMBER_TOKEN_RE.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = re.exec(trimmed)) !== null) {
    const raw = match[1];
    if (!raw) continue;
    const value = Number.parseFloat(raw.replace(/,/g, ''));
    if (Number.isNaN(value)) continue;
    numbers.push(match[2] ? value * 1000 : value);
  }

  if (numbers.length === 0) return { min: null, max: null, currency, period: unit };

  let min = numbers[0];
  let max = numbers.length > 1 ? numbers[numbers.length - 1] : numbers[0];
  if (min > max) [min, max] = [max, min];

  return {
    period: unit,
    min: Math.round(annualize(min, unit)),
    max: Math.round(annualize(max, unit)),
    currency,
  };
}

/**
 * Annualizes structured numeric min/max figures (as opposed to parsing them
 * out of a string) — for sources like Adzuna or USAJobs that already hand
 * back numbers plus a rate interval.
 */
/**
 * Lowest annual figure we will believe, in whatever currency the posting used.
 *
 * A structured feed that hands back 1 or 2 with no interval produced "$1–2 per
 * year" rows in the table. No real posting pays that in any currency we carry,
 * so a figure below this is a parse artefact, and no salary is better than a
 * fictional one — an absent salary shows as "Not posted", while a $1 salary
 * silently ranks the job against the user's target and loses.
 */
const MIN_CREDIBLE_ANNUAL = 1_000;

export function parseSalaryFigures(
  min: number | null | undefined,
  max: number | null | undefined,
  unit: SalaryUnit = 'year',
  currency: string | null = null,
): ParsedSalary {
  const toAnnual = (value: number | null | undefined): number | null => {
    if (value == null || Number.isNaN(value) || value <= 0) return null;
    return Math.round(annualize(value, unit));
  };

  const credible = (value: number | null): number | null =>
    value != null && value >= MIN_CREDIBLE_ANNUAL ? value : null;

  const annualMin = credible(toAnnual(min));
  const annualMax = credible(toAnnual(max));

  if (annualMin == null && annualMax == null) return { min: null, max: null, currency, period: unit };
  if (annualMin != null && annualMax != null && annualMin > annualMax) {
    return { min: annualMax, max: annualMin, currency, period: unit };
  }
  return { min: annualMin, max: annualMax, currency, period: unit };
}

// ------------------------------------------------------- salary from prose

/**
 * Adapters that get no structured compensation field (Greenhouse, Lever, and
 * Ashby postings that left compensation blank) still often state a range in
 * the description itself — mostly US pay-transparency-law boilerplate
 * ("Base Salary Range: $109,000.00 - $150,000.00"). `parseSalary` above
 * can't be pointed at a whole multi-thousand-character description: it takes
 * the first and last numeric token in whatever string it's given, and a full
 * description is full of unrelated numbers (years of experience, team size,
 * "Level 5", zip codes) that would silently produce a wrong salary — worse
 * than the honest "Not listed" it would otherwise show.
 *
 * This scans for an anchor word (salary/compensation/pay/wage/hiring range/
 * OTE), and only trusts a `$`-prefixed number pair found shortly after one —
 * numbers without a currency sign near them are never salary candidates here,
 * which is what keeps "Level 5" or "5 years" from being mistaken for one.
 * A plausible-annual-salary bounds check on top of that rejects two more
 * failure modes seen in real listings: hourly rates like "$19.00 - $20.06"
 * (far below the floor) and unrelated dollar amounts like "$2M in ARR" (far
 * above the ceiling).
 */
const SALARY_ANCHOR_RE =
  /\b(?:base\s+)?(?:salary|compensation|pay|wage|hiring\s+range|on\s*target\s*earnings|OTE)\b/gi;
// Deliberately NOT case-insensitive: a real currency code is always written
// uppercase ("CAD $102,000"). Matching case-insensitively here previously
// grabbed the tail of nearby words instead — "Salary $" -> "ARY" as a fake
// currency code, "range $" -> "NGE" — because [A-Z]{3} with /i matches any
// 3 letters, not just genuine uppercase ones. The rest of the pattern can
// stay case-insensitive; only this group must not.
// Separators seen between the two figures in real postings. The dash class
// must cover more than ASCII "-": Greenhouse/Ashby pay-transparency boilerplate
// overwhelmingly renders the range with an EM dash ("Pay Range $120,000 —
// $135,000 USD"), and en dash, non-breaking hyphen, and the Unicode minus all
// appear too. Missing the em dash alone dropped ~7k otherwise-parseable
// listings. "and" covers the other common phrasing, "expected to be between
// $90,900 and $120,000 per year" — it's safe here because the separator must
// sit immediately between the two figures, so prose like "salary of $100,000
// and a generous benefits package" doesn't match (no number follows "and"),
// and the plausibility bounds reject anything that slips through.
const SALARY_SEPARATOR = String.raw`(?:[-–—‐‑−]|to|To|and|AND|And)`;
const SALARY_RANGE_RE = new RegExp(
  String.raw`(\b[A-Z]{3}\b)?\s*\$\s*([\d,]+(?:\.\d{1,2})?)\s*([kK])?\s*${SALARY_SEPARATOR}\s*(?:[A-Z]{3}\s*)?\$?\s*([\d,]+(?:\.\d{1,2})?)\s*([kK])?`,
);
// The anchor word and the figures can be far apart: pay-transparency footers
// routinely enumerate a dozen states between "the salary range for this role
// in" and the actual numbers ("…Vermont, Virginia, Washington, and the District
// of Columbia, and the city of Cleveland is: $148,800 — $306,500"). 200 chars
// cut those off. Widening is safe because the range pattern still demands a
// currency sign and the plausibility bounds still apply.
const SALARY_WINDOW_CHARS = 420;
const MIN_PLAUSIBLE_ANNUAL_SALARY = 15_000;
const MAX_PLAUSIBLE_ANNUAL_SALARY = 800_000;

/**
 * A salary someone typed into a form ("$120k – $150k", "95,000", "$40/hr",
 * "GBP 60,000 - 70,000"), read with the same rules as a posting's pay line.
 * A single figure is both the minimum and the maximum. Null when it holds no
 * plausible pay.
 */
export function parseSalaryInput(text: string | null | undefined): ParsedSalary | null {
  const typed = text?.trim();
  if (!typed) return null;
  // The posting reader wants a pay word and a currency mark before a range.
  const marked = /[$£€]|\b[A-Z]{3}\b/.test(typed) ? typed : `$${typed}`;
  const range = extractSalaryFromDescription(`Salary: ${marked}`);
  if (range) return range;

  const single = /(?:\b([A-Z]{3})\s*)?([$£€])?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*([kK])?/.exec(typed);
  if (!single) return null;
  const amount = Number.parseFloat(single[3].replace(/,/g, '')) * (single[4] ? 1000 : 1);
  if (!Number.isFinite(amount)) return null;
  const hourly = /\b(per\s*hour|hourly)\b|\/\s*(hr|hour)\b/i.test(typed) || amount <= 200;
  const unit: SalaryUnit = hourly ? 'hour' : 'year';
  const annual = Math.round(annualize(amount, unit));
  if (annual < MIN_PLAUSIBLE_ANNUAL_SALARY || annual > MAX_PLAUSIBLE_ANNUAL_SALARY) return null;
  const currency = single[1]?.toUpperCase() || detectCurrency(typed) || 'USD';
  return { min: annual, max: annual, currency, period: unit };
}

/** Extracts a min/max salary from a full job description, or null if none found. */
export function extractSalaryFromDescription(text: string | null | undefined): ParsedSalary | null {
  if (!text) return null;

  const anchorRe = new RegExp(SALARY_ANCHOR_RE.source, 'gi');
  let anchor: RegExpExecArray | null;
  while ((anchor = anchorRe.exec(text)) !== null) {
    const snippet = text.slice(anchor.index, anchor.index + SALARY_WINDOW_CHARS);
    const range = snippet.match(SALARY_RANGE_RE);
    if (!range) continue;

    const [, currencyCode, minRaw, minK, maxRaw, maxK] = range;
    const a = Number.parseFloat(minRaw.replace(/,/g, '')) * (minK ? 1000 : 1);
    const b = Number.parseFloat(maxRaw.replace(/,/g, '')) * (maxK ? 1000 : 1);
    if (Number.isNaN(a) || Number.isNaN(b)) continue;

    // Some postings give an hourly rate under a "salary range" heading with no
    // unit marker at all ("Base salary range: $25.77 — $37.02"). Nobody earns
    // $25.77 a year, so figures this small under a pay anchor are hourly —
    // inferring it recovers a real range instead of discarding the row.
    const explicitlyHourly = /\b(per\s*hour|\/\s*hr\b|\/\s*hour\b|hourly)\b/i.test(snippet);
    const looksHourly = Math.max(a, b) <= 200 && Math.min(a, b) >= 7;
    const unit: SalaryUnit = explicitlyHourly || looksHourly ? 'hour' : 'year';
    const annualMin = Math.round(annualize(Math.min(a, b), unit));
    const annualMax = Math.round(annualize(Math.max(a, b), unit));
    if (annualMin < MIN_PLAUSIBLE_ANNUAL_SALARY || annualMax > MAX_PLAUSIBLE_ANNUAL_SALARY) {
      continue; // implausible for this anchor — keep scanning for a better one
    }

    const currency = currencyCode?.toUpperCase() || detectCurrency(snippet) || 'USD';
    return { min: annualMin, max: annualMax, currency, period: unit };
  }

  return null;
}

// ---------------------------------------------------------------- fingerprint

const REMOTE_LOCATION_RE = /\b(remote|anywhere|worldwide|distributed|work from home|wfh)\b/i;

function canon(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function coarsenLocation(job: Pick<IngestedJob, 'location' | 'remote_mode'>): string {
  if (job.remote_mode === 'remote') return 'remote';
  const location = job.location ?? '';
  if (REMOTE_LOCATION_RE.test(location)) return 'remote';
  const firstSegment = location.split(',')[0] ?? '';
  return canon(firstSegment);
}

/**
 * Cross-board dedupe key. Two postings of the same role on different boards
 * (e.g. Remotive and RemoteOK) must produce the same fingerprint, so this
 * only keys on company + title + a coarsened location — nothing
 * source-specific like external_id or url.
 */
export function fingerprint(job: IngestedJob): string {
  const company = canon(job.company);
  const title = canon(job.title);
  const location = coarsenLocation(job);
  const key = `${company}|${title}|${location}`;
  return createHash('sha256').update(key).digest('hex');
}
