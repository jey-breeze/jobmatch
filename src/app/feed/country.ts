/**
 * Best-effort country extraction from a job's free-text location string.
 *
 * Locations come straight from each ATS with no consistent shape: "London,
 * England, United Kingdom", "United States, Remote", "Toronto, ON, Canada",
 * and — the hard case — "Chicago, IL", which never spells out "United
 * States" at all. Non-US postings almost always name their country
 * explicitly in this dataset; US ones frequently don't, so a plain
 * country-name search alone would misclassify a large share of real US jobs
 * as "unknown". This also recognizes US state names/abbreviations and
 * Canadian province abbreviations as a fallback.
 *
 * Deliberately not exhaustive (no full world gazetteer of states/provinces/
 * cities) — the two most common gaps in this data (US states, Canadian
 * provinces) are covered; anything else with no explicit country name
 * returns null and is simply not filterable, rather than guessed at.
 */

const COUNTRY_ALIASES: Record<string, string> = {
  'united states': 'United States',
  usa: 'United States',
  'u.s.a.': 'United States',
  'u.s.': 'United States',
  us: 'United States',
  'united kingdom': 'United Kingdom',
  uk: 'United Kingdom',
  'u.k.': 'United Kingdom',
  england: 'United Kingdom',
  scotland: 'United Kingdom',
  wales: 'United Kingdom',
  'northern ireland': 'United Kingdom',
  canada: 'Canada',
  germany: 'Germany',
  france: 'France',
  ireland: 'Ireland',
  netherlands: 'Netherlands',
  'the netherlands': 'Netherlands',
  spain: 'Spain',
  portugal: 'Portugal',
  italy: 'Italy',
  poland: 'Poland',
  switzerland: 'Switzerland',
  austria: 'Austria',
  belgium: 'Belgium',
  denmark: 'Denmark',
  sweden: 'Sweden',
  norway: 'Norway',
  finland: 'Finland',
  australia: 'Australia',
  'new zealand': 'New Zealand',
  india: 'India',
  singapore: 'Singapore',
  japan: 'Japan',
  'south korea': 'South Korea',
  china: 'China',
  'hong kong': 'Hong Kong',
  israel: 'Israel',
  brazil: 'Brazil',
  mexico: 'Mexico',
  argentina: 'Argentina',
  chile: 'Chile',
  colombia: 'Colombia',
  'south africa': 'South Africa',
  nigeria: 'Nigeria',
  kenya: 'Kenya',
  egypt: 'Egypt',
  'united arab emirates': 'United Arab Emirates',
  uae: 'United Arab Emirates',
  philippines: 'Philippines',
  indonesia: 'Indonesia',
  vietnam: 'Vietnam',
  thailand: 'Thailand',
  malaysia: 'Malaysia',
  romania: 'Romania',
  ukraine: 'Ukraine',
  greece: 'Greece',
  'czech republic': 'Czech Republic',
  czechia: 'Czech Republic',
  hungary: 'Hungary',
  turkey: 'Turkey',
  pakistan: 'Pakistan',
  bangladesh: 'Bangladesh',
  'sri lanka': 'Sri Lanka',
};

// Sorted longest-first so multi-word names ("united arab emirates") win over
// any shorter substring before a word-boundary alternation could prefer it.
const COUNTRY_MATCH_RE = new RegExp(
  `\\b(${Object.keys(COUNTRY_ALIASES)
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')})\\b`,
  'i',
);

const US_STATE_NAMES = [
  'alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut',
  'delaware', 'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa',
  'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan',
  'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada',
  'new hampshire', 'new jersey', 'new mexico', 'new york', 'north carolina',
  'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island',
  'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont',
  'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming',
  'washington d.c.', 'washington dc', 'district of columbia', 'puerto rico',
];
const US_STATE_NAME_RE = new RegExp(`\\b(${US_STATE_NAMES.join('|')})\\b`, 'i');

// Case-sensitive on purpose: lowercase 2-letter codes collide with common
// English words ("in", "or", "me", "oh", "pa"...). Real location strings
// keep these uppercase ("Chicago, IL"), so requiring exact-case avoids that.
const US_STATE_ABBR = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN',
  'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV',
  'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN',
  'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC', 'PR',
]);
const US_STATE_ABBR_RE = /\b([A-Z]{2})\b/;

const CA_PROVINCE_ABBR = new Set(['ON', 'BC', 'QC', 'AB', 'MB', 'SK', 'NS', 'NB', 'NL', 'PE', 'YT', 'NT', 'NU']);
const CA_PROVINCE_ABBR_RE = /\b([A-Z]{2})\b/g;

/** Best-effort country name for a job's location text, or null if it can't be determined. */
export function parseCountry(location: string | null | undefined): string | null {
  if (!location) return null;

  // Some sources join location parts with hyphens/slashes ("Remote-United-
  // States", "Milwaukie, OR/ Seattle, WA"), which breaks the \bunited states\b
  // word-boundary match. Normalize those separators to spaces first. Case is
  // preserved — the state-abbreviation matching below is case-sensitive.
  const text = location.replace(/[-/]+/g, ' ');

  const explicit = text.match(COUNTRY_MATCH_RE);
  if (explicit) return COUNTRY_ALIASES[explicit[1].toLowerCase()];

  if (US_STATE_NAME_RE.test(text)) return 'United States';

  const abbrMatch = text.match(US_STATE_ABBR_RE);
  if (abbrMatch && US_STATE_ABBR.has(abbrMatch[1])) return 'United States';

  // Canadian province abbreviation: scan all 2-letter tokens (a US-state
  // check already ran above, so a code here is either a province or unknown).
  let provinceMatch: RegExpExecArray | null;
  const provinceRe = new RegExp(CA_PROVINCE_ABBR_RE.source, 'g');
  while ((provinceMatch = provinceRe.exec(text)) !== null) {
    if (CA_PROVINCE_ABBR.has(provinceMatch[1])) return 'Canada';
  }

  return null;
}
