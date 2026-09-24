import { describe, expect, it } from 'vitest';
import {
  extractSalaryFromDescription,
  fingerprint,
  inferRemoteMode,
  normalizeText,
  parseSalary,
  parseSalaryFigures,
  storableText,
  truncateDescription,
  MAX_DESCRIPTION_CHARS,
} from '../normalize';
import type { IngestedJob } from '@/lib/types';

function makeJob(overrides: Partial<IngestedJob>): IngestedJob {
  return {
    source_type: 'remotive',
    source_name: 'Remotive',
    external_id: '1',
    title: 'Senior Backend Engineer',
    company: 'Acme Corp',
    location: 'Remote',
    remote_mode: 'remote',
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    description: null,
    url: 'https://example.com/job/1',
    posted_at: null,
    ...overrides,
  };
}

describe('normalizeText', () => {
  it('collapses whitespace and strips HTML tags', () => {
    expect(normalizeText('<p>Hello   \n\n  world</p>')).toBe('Hello world');
  });

  it('decodes common named entities', () => {
    expect(normalizeText('Fish &amp; Chips &mdash; great job')).toBe('Fish & Chips — great job');
  });

  it('decodes double-encoded entities (Greenhouse-style content)', () => {
    // Simulates Greenhouse's `content` field: the HTML tags themselves are
    // entity-encoded, so "&lt;h2&gt;" must decode to "<h2>" before tags are
    // stripped, not be left as literal text.
    const input = '&lt;h2&gt;Who we are&lt;/h2&gt;&lt;p&gt;We do things&amp;nbsp;here.&lt;/p&gt;';
    expect(normalizeText(input)).toBe('Who we are We do things here.');
  });

  it('returns empty string for null/undefined/empty input', () => {
    expect(normalizeText(null)).toBe('');
    expect(normalizeText(undefined)).toBe('');
    expect(normalizeText('')).toBe('');
  });
});

describe('truncateDescription', () => {
  it('leaves short text untouched', () => {
    expect(truncateDescription('short')).toBe('short');
  });

  it('caps at MAX_DESCRIPTION_CHARS', () => {
    const long = 'x'.repeat(MAX_DESCRIPTION_CHARS + 500);
    const result = truncateDescription(long);
    expect(result).not.toBeNull();
    expect(result?.length).toBe(MAX_DESCRIPTION_CHARS);
  });

  it('returns null for empty input', () => {
    expect(truncateDescription(null)).toBeNull();
    expect(truncateDescription('')).toBeNull();
  });
});

describe('inferRemoteMode', () => {
  it('detects remote from a location string', () => {
    expect(inferRemoteMode('Remote (US)')).toBe('remote');
    expect(inferRemoteMode('Anywhere in the world')).toBe('remote');
    expect(inferRemoteMode('Work from home, flexible hours')).toBe('remote');
  });

  it('detects hybrid over remote when both appear', () => {
    expect(inferRemoteMode('Hybrid - NYC (2 days remote)')).toBe('hybrid');
  });

  it('detects onsite', () => {
    expect(inferRemoteMode('On-site in San Francisco, CA')).toBe('onsite');
    expect(inferRemoteMode('This role requires in-person attendance daily')).toBe('onsite');
  });

  it('treats negated remote as onsite', () => {
    expect(inferRemoteMode('This is not a remote position')).toBe('onsite');
  });

  it('returns null when nothing is detectable', () => {
    expect(inferRemoteMode('New York, NY (HQ)')).toBeNull();
    expect(inferRemoteMode(null)).toBeNull();
    expect(inferRemoteMode('')).toBeNull();
  });
});

describe('parseSalary', () => {
  it('parses an hourly rate and annualizes it (x2080)', () => {
    expect(parseSalary('$45/hr')).toEqual({ min: 93600, max: 93600, currency: 'USD', period: 'hour' });
    expect(parseSalary('$40 per hour')).toEqual({ min: 83200, max: 83200, currency: 'USD', period: 'hour' });
  });

  it('parses a "k" suffix figure', () => {
    expect(parseSalary('$120k')).toEqual({ min: 120000, max: 120000, currency: 'USD', period: 'year' });
  });

  it('parses a salary range', () => {
    expect(parseSalary('$100k - $130k')).toEqual({ min: 100000, max: 130000, currency: 'USD', period: 'year' });
  });

  it('parses a non-USD range', () => {
    expect(parseSalary('£60k - £75k')).toEqual({ min: 60000, max: 75000, currency: 'GBP', period: 'year' });
  });

  it('returns nulls for unparseable input rather than guessing', () => {
    expect(parseSalary('Competitive salary')).toEqual({ min: null, max: null, currency: null, period: 'year' });
    expect(parseSalary(null)).toEqual({ min: null, max: null, currency: null, period: 'year' });
    expect(parseSalary('')).toEqual({ min: null, max: null, currency: null, period: 'year' });
  });
});

describe('parseSalaryFigures', () => {
  it('annualizes structured hourly figures', () => {
    expect(parseSalaryFigures(40, 60, 'hour', 'USD')).toEqual({
      min: 83200,
      max: 124800,
      currency: 'USD',
      period: 'hour',
    });
  });

  it('passes through annual figures unchanged', () => {
    expect(parseSalaryFigures(90000, 120000, 'year', 'USD')).toEqual({
      min: 90000,
      max: 120000,
      currency: 'USD', period: 'year' });
  });

  it('treats zero/negative as unknown, not guessing', () => {
    expect(parseSalaryFigures(0, 0, 'year', 'USD')).toEqual({ min: null, max: null, currency: 'USD', period: 'year' });
  });

  it('returns nulls when both figures are missing', () => {
    expect(parseSalaryFigures(null, null, 'year', 'USD')).toEqual({
      min: null,
      max: null,
      currency: 'USD', period: 'year' });
  });
});

describe('extractSalaryFromDescription', () => {
  // Real phrasing pulled from live Greenhouse/Lever postings (pay-transparency
  // boilerplate), to make sure the anchor + range regex actually matches what
  // companies write, not an idealized format.
  it.each([
    ['Base Salary Range: $140,625.00 - $206,250.00 . The base salary range represents...', 140625, 206250],
    ['Base salary compensation range: $150,000 - 170,000 Please note...', 150000, 170000],
    ['The annual base salary range for this full-time position is $55,000-65,000 (less applicable taxes).', 55000, 65000],
    ['Compensation includes a full time base salary of $170,000 - $200,000 (based on level & experience).', 170000, 200000],
    ['COMPENSATION Base Salary $200,000 - $500,000++ Cash Bonus Sizable performance bonus', 200000, 500000],
  ])('extracts %s -> %i-%i', (text, min, max) => {
    expect(extractSalaryFromDescription(text)).toEqual({ min, max, currency: 'USD', period: 'year' });
  });

  // Separator variants. The em dash is the single highest-volume format in the
  // corpus — Greenhouse pay-transparency footers render the range that way, and
  // not accepting it silently dropped ~7k otherwise-parseable listings.
  it.each([
    ['em dash', 'Acquia is an equal opportunity (EEO) employer. Pay Range $120,000 — $135,000 USD', 120000, 135000],
    ['en dash', 'Pay Range $120,000 – $135,000 USD', 120000, 135000],
    ['unicode minus', 'Pay Range $120,000 − $135,000 USD', 120000, 135000],
    ['"and"', 'The base pay range for this position is expected to be between $90,900 and $120,000 per year.', 90900, 120000],
  ])('accepts a range separated by %s', (_label, text, min, max) => {
    expect(extractSalaryFromDescription(text)).toEqual({ min, max, currency: 'USD', period: 'year' });
  });

  it('handles a currency code repeated before both figures', () => {
    // "between CAD $96,400 and CAD $142,660" — the second figure carries its
    // own currency code, which must not break the match.
    const result = extractSalaryFromDescription(
      'The base pay range for this position in British Columbia is expected to be between CAD $96,400 and CAD $142,660 per year.',
    );
    expect(result).toEqual({ min: 96400, max: 142660, currency: 'CAD', period: 'year' });
  });

  it('does not treat prose following "and" as the top of a range', () => {
    // Real posting: a single salary followed by unrelated benefits amounts.
    // Allowing "and" as a separator must not turn the $2,000 development
    // stipend into the range's other end — better to report nothing.
    expect(
      extractSalaryFromDescription(
        'This is a full-time position with a competitive annual salary of $100,000 and a generous benefits package that includes professional development, $2,000 in annual stipend.',
      ),
    ).toBeNull();
  });

  it('finds a range separated from its anchor by a long list of states', () => {
    // Real pay-transparency footers enumerate every covered jurisdiction
    // between the anchor and the figures. A 200-char window cut those off and
    // ~2k postings went unparsed as a result.
    const text =
      'The salary range for this role in Colorado, Connecticut, Hawaii, Illinois, Maryland, ' +
      'Minnesota, Nevada, New Jersey, New York, Vermont, Virginia, Washington, and the District ' +
      'of Columbia, and the city of Cleveland is: $148,800 — $306,500 USD';
    expect(extractSalaryFromDescription(text)).toEqual({
      min: 148800,
      max: 306500,
      currency: 'USD', period: 'year' });
  });

  it('infers an hourly rate stated under a salary heading with no unit', () => {
    // "Base salary range: $25.77 — $37.02" carries no "per hour", but nobody
    // earns $25.77 a year. Discarding it lost a real range.
    expect(extractSalaryFromDescription('Base salary range: $25.77 — $37.02 USD')).toEqual({
      min: Math.round(25.77 * 2080),
      max: Math.round(37.02 * 2080),
      currency: 'USD', period: 'hour' });
  });

  it('does not treat a genuine annual range as hourly', () => {
    // The inference is bounded: only figures small enough to be impossible as
    // annual pay are read as hourly.
    expect(extractSalaryFromDescription('Base salary range: $95,000 — $130,000')).toEqual({
      min: 95000,
      max: 130000,
      currency: 'USD', period: 'year' });
  });

  it('picks up a non-USD currency code stated before the amount', () => {
    const result = extractSalaryFromDescription(
      "AbCellera's hiring range for this role is CAD $102,000 - $128,000 annually.",
    );
    expect(result).toEqual({ min: 102000, max: 128000, currency: 'CAD', period: 'year' });
  });

  it('annualizes an hourly rate rather than reporting it as-is', () => {
    // Real trap: this is a real posting's phrasing. $19-20/hr must not surface
    // as a $19-$20 "salary".
    const result = extractSalaryFromDescription(
      'Job Title: Unarmed Security Guard - Driving Pay Rate: $19.00 - $20.06 per hour Location: Los Angeles',
    );
    expect(result).toEqual({ min: Math.round(19 * 2080), max: Math.round(20.06 * 2080), currency: 'USD', period: 'hour' });
  });

  it('does not mistake a job level for the low end of the range', () => {
    // "Level 5" has no $ sign, so it must never become the min figure.
    const result = extractSalaryFromDescription(
      'Level 5 role, base salary range $75,000 - $115,000 per year (full-time schedule).',
    );
    expect(result).toEqual({ min: 75000, max: 115000, currency: 'USD', period: 'year' });
  });

  it('rejects an unrelated dollar amount near an anchor word (too large to be a salary)', () => {
    expect(
      extractSalaryFromDescription('Own compensation planning for a $2,500,000 marketing budget.'),
    ).toBeNull();
  });

  it('rejects text with no anchor word at all', () => {
    expect(extractSalaryFromDescription('We raised a $2,000,000 - $5,000,000 seed round last year.')).toBeNull();
  });

  it('returns null for plain descriptions with no salary mentioned', () => {
    expect(extractSalaryFromDescription('We are looking for a Senior Backend Engineer to join our team.')).toBeNull();
  });

  it('returns null for empty/missing input', () => {
    expect(extractSalaryFromDescription('')).toBeNull();
    expect(extractSalaryFromDescription(null)).toBeNull();
    expect(extractSalaryFromDescription(undefined)).toBeNull();
  });
});

describe('fingerprint', () => {
  it('collapses the same role posted on two different boards', () => {
    const remotive = makeJob({
      source_type: 'remotive',
      title: 'Senior Backend Engineer',
      company: 'Acme Corp',
      location: 'Americas, Europe',
      remote_mode: 'remote',
    });
    const remoteok = makeJob({
      source_type: 'remoteok',
      title: 'Senior Backend Engineer',
      company: 'Acme Corp',
      location: 'Worldwide',
      remote_mode: 'remote',
    });

    expect(fingerprint(remotive)).toBe(fingerprint(remoteok));
  });

  it('is insensitive to case and punctuation in company/title', () => {
    const a = makeJob({ title: 'Senior Backend Engineer', company: 'Acme Corp' });
    const b = makeJob({ title: 'senior   backend-engineer', company: 'ACME, Corp.' });

    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it('distinguishes genuinely different roles', () => {
    const a = makeJob({ title: 'Senior Backend Engineer', company: 'Acme Corp' });
    const b = makeJob({ title: 'Senior Frontend Engineer', company: 'Acme Corp' });
    const c = makeJob({ title: 'Senior Backend Engineer', company: 'Widgets Inc' });

    expect(fingerprint(a)).not.toBe(fingerprint(b));
    expect(fingerprint(a)).not.toBe(fingerprint(c));
  });

  it('distinguishes non-remote roles by coarsened location', () => {
    const nyc = makeJob({
      title: 'Product Designer',
      company: 'Acme Corp',
      location: 'New York, NY',
      remote_mode: 'onsite',
    });
    const sf = makeJob({
      title: 'Product Designer',
      company: 'Acme Corp',
      location: 'San Francisco, CA',
      remote_mode: 'onsite',
    });

    expect(fingerprint(nyc)).not.toBe(fingerprint(sf));
  });
});

describe('salary plausibility floor', () => {
  it('rejects figures no posting could mean', () => {
    // Ashby handed back 1–2 with no interval; these reached the table as
    // "$1–2 per year" and ranked against a six-figure target.
    expect(parseSalaryFigures(1, 2, 'year', 'SGD')).toMatchObject({ min: null, max: null });
    expect(parseSalaryFigures(1, 1, 'year', 'USD')).toMatchObject({ min: null, max: null });
  });

  it('keeps a low but real wage once annualized', () => {
    // $20/hour is $41,600 — plausible, and must survive the floor.
    expect(parseSalaryFigures(20, 20, 'hour', 'USD').min).toBe(41_600);
  });

  it('drops only the implausible half of a range', () => {
    const parsed = parseSalaryFigures(1, 90_000, 'year', 'USD');
    expect(parsed.min).toBeNull();
    expect(parsed.max).toBe(90_000);
  });

  it('leaves an absent salary absent', () => {
    expect(parseSalaryFigures(null, null, 'year', 'USD')).toMatchObject({ min: null, max: null });
  });
});

describe('text Postgres and JSON can store', () => {
  it('never cuts a description between the halves of an emoji', () => {
    // An emoji (two UTF-16 units) straddling the limit: loopio's real case.
    const text = 'a'.repeat(MAX_DESCRIPTION_CHARS - 1) + '😀' + 'tail';
    const cut = truncateDescription(text) ?? '';
    expect(cut).toBe('a'.repeat(MAX_DESCRIPTION_CHARS - 1));
    expect(() => JSON.parse(JSON.stringify(cut))).not.toThrow();
    expect(/[\uD800-\uDBFF]$/.test(cut)).toBe(false);
  });

  it('still cuts at the limit when no emoji is in the way', () => {
    expect(truncateDescription('b'.repeat(MAX_DESCRIPTION_CHARS + 50))).toHaveLength(MAX_DESCRIPTION_CHARS);
  });

  it('drops NUL characters and lone surrogates, and keeps whole emoji', () => {
    expect(storableText('AI in Recruitment \uD83D')).toBe('AI in Recruitment ');
    expect(storableText('\uDE00 stray low half')).toBe(' stray low half');
    expect(storableText('Nul\u0000 byte')).toBe('Nul byte');
    expect(storableText('Rocket 🚀 launch')).toBe('Rocket 🚀 launch');
    expect(storableText('plain')).toBe('plain');
  });
});
