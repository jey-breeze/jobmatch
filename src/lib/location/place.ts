/**
 * Places: whether a job is somewhere the user said they'd work.
 *
 * This replaces word overlap between the user's location and the job's
 * ("san francisco ca" against "san jose ca" shared "san" and "ca", and scored
 * San Jose as well as San Francisco itself, while "San Francisco, California"
 * only half matched because CA isn't California). Places are read as city and
 * state, a user's city brings its metro area with it, and a posting that
 * lists several cities matches when any of them does.
 *
 * Pure and deterministic, no network: the same answer in the feed (which
 * filters on it), the score (which weighs it) and the card.
 *
 * US only for cities and metros. Elsewhere, country is what's checked (see
 * jobIsAbroad), and a foreign city simply doesn't match a US one.
 */

import type { PlaceFit } from '@/lib/types';

const STATES: [string, string][] = [
  ['AL', 'alabama'], ['AK', 'alaska'], ['AZ', 'arizona'], ['AR', 'arkansas'], ['CA', 'california'],
  ['CO', 'colorado'], ['CT', 'connecticut'], ['DE', 'delaware'], ['DC', 'district of columbia'],
  ['FL', 'florida'], ['GA', 'georgia'], ['HI', 'hawaii'], ['ID', 'idaho'], ['IL', 'illinois'],
  ['IN', 'indiana'], ['IA', 'iowa'], ['KS', 'kansas'], ['KY', 'kentucky'], ['LA', 'louisiana'],
  ['ME', 'maine'], ['MD', 'maryland'], ['MA', 'massachusetts'], ['MI', 'michigan'], ['MN', 'minnesota'],
  ['MS', 'mississippi'], ['MO', 'missouri'], ['MT', 'montana'], ['NE', 'nebraska'], ['NV', 'nevada'],
  ['NH', 'new hampshire'], ['NJ', 'new jersey'], ['NM', 'new mexico'], ['NY', 'new york'],
  ['NC', 'north carolina'], ['ND', 'north dakota'], ['OH', 'ohio'], ['OK', 'oklahoma'], ['OR', 'oregon'],
  ['PA', 'pennsylvania'], ['RI', 'rhode island'], ['SC', 'south carolina'], ['SD', 'south dakota'],
  ['TN', 'tennessee'], ['TX', 'texas'], ['UT', 'utah'], ['VT', 'vermont'], ['VA', 'virginia'],
  ['WA', 'washington'], ['WV', 'west virginia'], ['WI', 'wisconsin'], ['WY', 'wyoming'],
];
const STATE_BY_ABBR = new Map(STATES.map(([a]) => [a, a]));
const STATE_BY_NAME = new Map(STATES.map(([a, n]) => [n, a]));

/**
 * Metro areas, by the cities in them and the names postings use for the
 * whole. Kept short and hand checked: a city in here brings the rest of its
 * metro along, so a wrong entry would show someone jobs they can't commute to.
 */
interface Metro {
  id: string;
  names: string[];
  cities: [string, string][];
}

const METROS: Metro[] = [
  {
    id: 'sf_bay',
    names: ['bay area', 'sf bay area', 'san francisco bay area', 'silicon valley', 'sf'],
    cities: [
      ['san francisco', 'CA'], ['south san francisco', 'CA'], ['oakland', 'CA'], ['berkeley', 'CA'],
      ['emeryville', 'CA'], ['san mateo', 'CA'], ['redwood city', 'CA'], ['menlo park', 'CA'],
      ['palo alto', 'CA'], ['mountain view', 'CA'], ['sunnyvale', 'CA'], ['santa clara', 'CA'],
      ['san jose', 'CA'], ['cupertino', 'CA'], ['fremont', 'CA'], ['foster city', 'CA'],
      ['burlingame', 'CA'], ['san bruno', 'CA'], ['milpitas', 'CA'], ['walnut creek', 'CA'],
    ],
  },
  {
    id: 'nyc',
    names: ['nyc', 'new york city', 'new york metro', 'new york city metro', 'greater new york'],
    cities: [
      ['new york', 'NY'], ['brooklyn', 'NY'], ['queens', 'NY'], ['manhattan', 'NY'], ['bronx', 'NY'],
      ['jersey city', 'NJ'], ['hoboken', 'NJ'], ['newark', 'NJ'], ['stamford', 'CT'], ['white plains', 'NY'],
    ],
  },
  {
    id: 'la',
    names: ['los angeles metro', 'greater los angeles', 'la metro'],
    cities: [
      ['los angeles', 'CA'], ['santa monica', 'CA'], ['culver city', 'CA'], ['pasadena', 'CA'],
      ['burbank', 'CA'], ['glendale', 'CA'], ['long beach', 'CA'], ['el segundo', 'CA'], ['playa vista', 'CA'],
    ],
  },
  {
    id: 'seattle',
    names: ['greater seattle', 'seattle metro', 'puget sound'],
    cities: [['seattle', 'WA'], ['bellevue', 'WA'], ['redmond', 'WA'], ['kirkland', 'WA'], ['tacoma', 'WA']],
  },
  {
    id: 'boston',
    names: ['greater boston', 'boston metro'],
    cities: [
      ['boston', 'MA'], ['cambridge', 'MA'], ['somerville', 'MA'], ['waltham', 'MA'],
      ['burlington', 'MA'], ['needham', 'MA'], ['newton', 'MA'],
    ],
  },
  {
    id: 'dc',
    names: ['washington dc', 'washington d.c.', 'dc metro', 'washington metro', 'dmv'],
    cities: [
      ['washington', 'DC'], ['arlington', 'VA'], ['alexandria', 'VA'], ['reston', 'VA'], ['mclean', 'VA'],
      ['tysons', 'VA'], ['herndon', 'VA'], ['bethesda', 'MD'], ['silver spring', 'MD'], ['rockville', 'MD'],
    ],
  },
  {
    id: 'chicago',
    names: ['chicagoland', 'greater chicago'],
    cities: [['chicago', 'IL'], ['evanston', 'IL'], ['oak brook', 'IL'], ['schaumburg', 'IL']],
  },
  {
    id: 'austin',
    names: ['greater austin'],
    cities: [['austin', 'TX'], ['round rock', 'TX']],
  },
  {
    id: 'dfw',
    names: ['dfw', 'dallas fort worth', 'dallas-fort worth'],
    cities: [['dallas', 'TX'], ['fort worth', 'TX'], ['plano', 'TX'], ['irving', 'TX'], ['frisco', 'TX']],
  },
  {
    id: 'denver',
    names: ['denver metro', 'front range'],
    cities: [['denver', 'CO'], ['boulder', 'CO'], ['aurora', 'CO']],
  },
];

const METRO_BY_NAME = new Map<string, Metro>();
const METRO_BY_CITY = new Map<string, Metro>();
for (const m of METROS) {
  for (const n of m.names) METRO_BY_NAME.set(n, m);
  for (const [city, st] of m.cities) METRO_BY_CITY.set(`${city}|${st}`, m);
}

/** One place read from a location string. */
export interface Place {
  /** Lowercased city, or null for a state, metro or country alone. */
  city: string | null;
  /** Two letter US state, when one was read. */
  state: string | null;
  /** The metro area the city (or the text) belongs to. */
  metro: string | null;
  /** The text names a country and nothing finer ("United States", "USA"). */
  countryOnly: boolean;
  /** The text says remote. */
  remote: boolean;
}

const COUNTRY_ONLY =
  /^(united states( of america)?|usa|us|u\.s\.a?\.?|america|anywhere( in( the)?)?( us| usa| united states)?|nationwide|multiple locations|various locations|flexible)$/;

function clean(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b\d{5}(-\d{4})?\b/g, ' ') // ZIP codes
    .replace(/[()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stateFrom(token: string): string | null {
  const t = token.trim();
  const upper = t.toUpperCase().replace(/\./g, '');
  if (upper.length === 2 && STATE_BY_ABBR.has(upper)) return upper;
  return STATE_BY_NAME.get(t.toLowerCase()) ?? null;
}

/** One segment ("San Francisco, CA", "Remote - US", "SF Bay Area") into a place. */
function parseSegment(raw: string): Place | null {
  const remote = /\bremote\b|\bwork from home\b|\bwfh\b/i.test(raw);
  let text = clean(raw.replace(/\b(remote|hybrid|on-?site|in-?office|work from home|wfh)\b/gi, ' '))
    .replace(/^[\s,:|•–-]+|[\s,:|•–-]+$/g, '')
    .trim();

  if (!text) return remote ? { city: null, state: null, metro: null, countryOnly: true, remote } : null;

  // Drop a trailing country: "San Francisco, CA, USA". It needs a comma or
  // space before it, so "Columbus" keeps its "us".
  if (!COUNTRY_ONLY.test(text)) text = text.replace(/(?:,\s*|\s+)(united states( of america)?|usa|us)$/, '').trim();
  if (!text || COUNTRY_ONLY.test(text)) return { city: null, state: null, metro: null, countryOnly: true, remote };

  const metroByName = METRO_BY_NAME.get(text.replace(/[,]/g, '').trim());
  if (metroByName) return { city: null, state: null, metro: metroByName.id, countryOnly: false, remote };

  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  let city: string | null = null;
  let state: string | null = null;
  if (parts.length >= 2) {
    city = parts[0];
    state = stateFrom(parts[1]);
  } else {
    // "California" alone, or "Austin TX", or a bare city. "New York" alone
    // almost always means the city, not the state.
    state = parts[0] === 'new york' ? null : stateFrom(parts[0]);
    if (!state) {
      const m = parts[0].match(/^(.*\S)\s+([a-z]{2})$/);
      const tail = m ? stateFrom(m[2]) : null;
      if (m && tail) {
        city = m[1];
        state = tail;
      } else {
        city = parts[0];
      }
    }
  }
  if (city && METRO_BY_NAME.has(city)) {
    return { city: null, state, metro: METRO_BY_NAME.get(city)?.id ?? null, countryOnly: false, remote };
  }
  // "New York, NY" and "Washington, DC" are cities; "New York" alone is the city too.
  if (city && !state) {
    const guess = [...METRO_BY_CITY.keys()].find((k) => k.startsWith(`${city}|`));
    if (guess) state = guess.split('|')[1];
  }
  const metro = city && state ? METRO_BY_CITY.get(`${city}|${state}`)?.id ?? null : null;
  return { city, state, metro, countryOnly: false, remote };
}

/**
 * Every place a location string names. Postings join several with ";", "|",
 * "/", " or " or line breaks: "Boston, MA; New York, NY; San Francisco, CA".
 */
export function parsePlaces(location: string | null | undefined): Place[] {
  if (!location) return [];
  return location
    .split(/;|\||\n|\s\/\s|\/(?=\s*[A-Z])|\bor\b/)
    .map(parseSegment)
    .filter((p): p is Place => p !== null);
}

/** Whether one of the user's places covers one of the job's. */
function covers(want: Place, job: Place): boolean {
  if (want.metro && job.metro) return want.metro === job.metro;
  if (want.city && job.city) return want.city === job.city && (!want.state || !job.state || want.state === job.state);
  // A state alone covers every place in it, either way round: someone who
  // chose "California" takes "Oakland, CA", and a posting that says only
  // "California" is open to someone in Oakland.
  if (want.state && !want.city && !want.metro) return job.state === want.state;
  if (job.state && !job.city && !job.metro) return want.state === job.state;
  return false;
}

/**
 * How a job's location stands against the user's chosen places:
 * 'match' (one of theirs, or remote when they accept remote), 'outside' (it
 * names places and none is theirs), 'unclear' (blank, "Multiple locations",
 * the country alone) or 'any' (they chose no places).
 */
export type { PlaceFit } from '@/lib/types';

export interface PlaceInput {
  /** The job's location text. */
  location: string | null | undefined;
  remoteMode: string | null | undefined;
  /** The user's chosen locations (profile.locations). Empty means anywhere. */
  wanted: readonly string[];
  /** The user's accepted work modes; empty means no preference. */
  remoteModes: readonly string[];
  /** The job is in another country (jobIsAbroad). */
  abroad: boolean;
}

/**
 * Whether a job is in the user's places.
 *
 * - No places chosen, or "Anywhere in the US" among them: 'any'.
 * - Another country: 'outside'.
 * - Remote: 'match' when they accept remote work (or set no preference),
 *   otherwise 'outside', since they asked for work in their places.
 * - Otherwise: 'match' when any of the job's places is covered by any of
 *   theirs, 'unclear' when the job doesn't name a place finer than the
 *   country, 'outside' when it names places and none is theirs.
 */
export function placeFit({ location, remoteMode, wanted, remoteModes, abroad }: PlaceInput): PlaceFit {
  const chosen = wanted.flatMap((w) => parsePlaces(w));
  // "Anywhere in the US" (or "United States") next to a city still means anywhere.
  if (chosen.some((p) => p.countryOnly && !p.remote)) return 'any';
  const mine = chosen.filter((p) => !p.countryOnly);
  if (mine.length === 0) return 'any';
  if (abroad) return 'outside';

  const places = parsePlaces(location);
  const remote = remoteMode === 'remote' || (remoteMode == null && places.length > 0 && places.every((p) => p.remote));
  if (remote) return remoteModes.length === 0 || remoteModes.includes('remote') ? 'match' : 'outside';

  const named = places.filter((p) => !p.countryOnly);
  if (named.length === 0) return 'unclear';
  return named.some((job) => mine.some((want) => covers(want, job))) ? 'match' : 'outside';
}
