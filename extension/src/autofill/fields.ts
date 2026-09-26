import type { ApplicationProfileData } from '../../../src/lib/ext/protocol';

/**
 * What an application-form field is asking for, and which of a question's
 * options answers it. Pure, so it's unit-tested; fill.ts does the DOM work.
 *
 * Classification reads the field's own descriptors (label, name, id,
 * placeholder, `autocomplete`, input type) and is deliberately narrow: a field
 * that doesn't clearly match is left for the user. Refusal comes first, so a
 * password, payment or ID-number field is never filled whatever else it says.
 */

export type TextKind =
  | 'first_name'
  | 'last_name'
  | 'full_name'
  | 'preferred_name'
  | 'pronouns'
  | 'email'
  | 'phone'
  | 'city'
  | 'region'
  | 'country'
  | 'postal_code'
  | 'location'
  | 'linkedin'
  | 'github'
  | 'portfolio'
  | 'website';

export type QuestionKind = 'work_authorized' | 'needs_sponsorship' | 'willing_to_relocate' | 'self_id';

export type FieldKind = TextKind | QuestionKind;

export interface FieldDescriptor {
  /** The question or label text a person reads. */
  label: string;
  name: string;
  id: string;
  placeholder: string;
  autocomplete: string;
  /** input type, or 'select' / 'textarea' / 'radio' / 'combobox'. */
  type: string;
}

/** Never filled, whatever the label: credentials, payment, government ids. */
const FORBIDDEN =
  /pass(word|code|phrase)|\bpin\b|card|\bcvv\b|\bcvc\b|security code|expir|iban|routing|account (number|no)|bank|\bssn\b|social security|national (id|insurance)|tax (id|number)|passport|driver'?s? licen[cs]e|date of birth|\bdob\b|birth ?date|salary|compensation|captcha/i;
const FORBIDDEN_AUTOCOMPLETE = /^(cc-|current-password|new-password|one-time-code|bday|transaction-)/i;

const AUTOCOMPLETE: Record<string, TextKind> = {
  'given-name': 'first_name',
  'family-name': 'last_name',
  name: 'full_name',
  nickname: 'preferred_name',
  email: 'email',
  tel: 'phone',
  'tel-national': 'phone',
  'address-level2': 'city',
  'address-level1': 'region',
  'country-name': 'country',
  country: 'country',
  'postal-code': 'postal_code',
  url: 'website',
};

/**
 * Label rules, tried in order: the specific before the general ("preferred
 * name" before "name"; LinkedIn before "website").
 */
const RULES: [RegExp, FieldKind][] = [
  [/sponsor/i, 'needs_sponsorship'],
  [/authori[sz]ed to work|authori[sz]ation to work|eligible to work|legally (able|permitted) to work|right to work|work authori[sz]ation/i, 'work_authorized'],
  [/relocat/i, 'willing_to_relocate'],
  [/\bgender\b|\bsex\b|\brace\b|ethnic|hispanic|latin[oax]|veteran|disabilit|sexual orientation|transgender/i, 'self_id'],
  [/linked\s*in/i, 'linkedin'],
  [/git\s*hub/i, 'github'],
  [/portfolio/i, 'portfolio'],
  [/pronoun/i, 'pronouns'],
  [/preferred (first )?name|nick\s*name|name you go by/i, 'preferred_name'],
  [/first\s*name|given\s*name|forename|\bfname\b/i, 'first_name'],
  [/last\s*name|surname|family\s*name|\blname\b/i, 'last_name'],
  [/e-?mail/i, 'email'],
  [/phone|mobile|\bcell\b|telephone/i, 'phone'],
  [/zip|postal|post code|postcode/i, 'postal_code'],
  [/^(current |home )?city\b|\btown\b/i, 'city'],
  [/^(state|province|region)\b|state\s*\/\s*province/i, 'region'],
  [/^country\b|country of residence/i, 'country'],
  [/^(current |your )?location\b|where (are you|do you) (currently )?(based|located|live)|city,? state/i, 'location'],
  [/web\s*site|personal (site|url|page)|\bblog\b|other (url|link)|^url\b/i, 'website'],
  [/^(full |legal |your )?name\b|full legal name|^name$/i, 'full_name'],
];

/**
 * Part of a phone number rather than the number: Workday's "Phone Extension",
 * "Phone Device Type" and "Country Phone Code". The whole number typed into an
 * extension box would be wrong, so these stay for the user.
 */
const PHONE_PART = /\b(extension|ext|device|(phone|number) type|type of (phone|number)|(country|dial(l?ing)?|area) (phone )?code)\b/i;

/** Labels naming a thing, not the applicant ("Company name", "Reference's email"). */
// Whole words: "Preferred first name" must not read as "referr(al)".
const NOT_ABOUT_YOU = /\b(company|employer|school|university|college|references?|referr(al|er|ed)|recruiter|manager|emergency|hiring|job title|position)\b/i;

const QUESTIONS = new Set<FieldKind>(['work_authorized', 'needs_sponsorship', 'willing_to_relocate', 'self_id']);

export function classifyField(field: FieldDescriptor): FieldKind | null {
  const all = [field.label, field.name, field.id, field.placeholder, field.autocomplete].join(' ');
  if (FORBIDDEN.test(all) || FORBIDDEN_AUTOCOMPLETE.test(field.autocomplete)) return null;
  // Before the type="tel" shortcut: an extension box can be a tel input too.
  const spaced = all.replace(/[_-]+/g, ' ');
  if (/phone|mobile|telephone|\bcell\b/i.test(spaced) && PHONE_PART.test(spaced)) return null;
  if (['password', 'hidden', 'file', 'submit', 'button', 'image', 'reset', 'date', 'number', 'range', 'color'].includes(field.type)) {
    return null;
  }

  const hint = field.autocomplete.split(/\s+/).pop()?.toLowerCase() ?? '';
  if (hint in AUTOCOMPLETE) return AUTOCOMPLETE[hint];
  if (field.type === 'email') return 'email';
  if (field.type === 'tel') return 'phone';

  const label = field.label.trim();
  // The question people read decides; name / id / placeholder only when there
  // is no label (a bare `<input name="linkedin">`).
  const text = label || [field.name.replace(/[_-]+/g, ' '), field.id.replace(/[_-]+/g, ' '), field.placeholder].join(' ');
  const aboutSomeoneElse = NOT_ABOUT_YOU.test(label);
  for (const [pattern, kind] of RULES) {
    if (!pattern.test(text)) continue;
    // "Company name" and "Your manager's email" aren't the applicant's details,
    // but a question to the applicant may name the employer ("authorized to
    // work for this company?").
    if (aboutSomeoneElse && !QUESTIONS.has(kind)) return null;
    return kind;
  }
  return null;
}

/** The text to type for a field, or null when the profile doesn't say. */
export function textFor(kind: TextKind, p: ApplicationProfileData): string | null {
  switch (kind) {
    case 'first_name':
      return p.first_name;
    case 'last_name':
      return p.last_name;
    case 'full_name':
      return [p.first_name, p.last_name].filter(Boolean).join(' ') || null;
    case 'preferred_name':
      return p.preferred_name;
    case 'pronouns':
      return p.pronouns;
    case 'email':
      return p.email;
    case 'phone':
      return p.phone;
    case 'city':
      return p.city;
    case 'region':
      return p.region;
    case 'country':
      return p.country;
    case 'postal_code':
      return p.postal_code;
    case 'location':
      return [p.city, p.region].filter(Boolean).join(', ') || null;
    case 'linkedin':
      return p.linkedin_url;
    case 'github':
      return p.github_url;
    // A website box takes the portfolio when that's all there is; a portfolio
    // box takes only a portfolio, so one link isn't entered twice.
    case 'portfolio':
      return p.portfolio_url;
    case 'website':
      return p.website_url ?? p.portfolio_url;
  }
}

/** The yes / no answer to a question, or null when the profile leaves it open. */
export function answerFor(kind: Exclude<QuestionKind, 'self_id'>, p: ApplicationProfileData): boolean | null {
  switch (kind) {
    case 'work_authorized':
      return p.work_authorized;
    case 'needs_sponsorship':
      return p.needs_sponsorship;
    case 'willing_to_relocate':
      return p.willing_to_relocate;
  }
}

const norm = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** A placeholder option ("Select...", "--") is never an answer. */
const PLACEHOLDER = /^(select|choose|please select|pick|--|—|-)\b|^$/i;

/** Whether a dropdown's shown text is its placeholder ("Select One"), not a choice. */
export function isPlaceholder(text: string): boolean {
  return PLACEHOLDER.test(text.trim());
}

/**
 * The option that answers yes or no: the one whose text starts with the word
 * ("Yes, I am authorized...", "No"). Null when there isn't exactly one.
 */
export function yesNoOption(options: string[], yes: boolean): number | null {
  const word = yes ? /^yes\b/i : /^no\b/i;
  const hits = options.map((o, i) => (word.test(o.trim()) ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? hits[0] : null;
}

const DECLINE = /decline|don.?t wish|do not wish|prefer not|choose not|not to (say|answer|disclose|identify)|rather not|i don.?t want to/i;

/** The "I don't wish to answer" option of a self-identification question. */
export function declineOption(options: string[]): number | null {
  const hits = options.map((o, i) => (DECLINE.test(o) && !PLACEHOLDER.test(o.trim()) ? i : -1)).filter((i) => i >= 0);
  return hits.length >= 1 ? hits[0] : null;
}

const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

const COUNTRY_ALIASES: Record<string, string[]> = {
  'united states': ['us', 'usa', 'u s', 'u s a', 'united states of america', 'america'],
  'united kingdom': ['uk', 'u k', 'great britain', 'britain', 'england'],
};

/** Every way a value might be written: "CA" and "California"; "USA" and "United States". */
function spellings(value: string): string[] {
  const v = norm(value);
  const out = new Set([v]);
  const upper = value.trim().toUpperCase();
  if (US_STATES[upper]) out.add(norm(US_STATES[upper]));
  for (const [abbr, name] of Object.entries(US_STATES)) if (norm(name) === v) out.add(norm(abbr));
  for (const [name, aliases] of Object.entries(COUNTRY_ALIASES)) {
    if (name === v || aliases.includes(v)) {
      out.add(name);
      for (const a of aliases) out.add(a);
    }
  }
  return [...out];
}

/** The option that is this value (a country or state list): exact text first, then a known spelling. */
export function valueOption(options: string[], value: string): number | null {
  const wanted = spellings(value);
  const texts = options.map(norm);
  const exact = texts.findIndex((t) => wanted.includes(t));
  if (exact >= 0) return exact;
  // Phone-country pickers append the dialing code: "United States +1". The
  // name alone must match, so "United States Minor Outlying Islands +1" doesn't.
  const bare = texts.map((t) => t.replace(/(\s\d+)+$/, '').trim());
  const bareExact = bare.findIndex((t) => wanted.includes(t));
  if (bareExact >= 0) return bareExact;
  // "United States (+1)", "CA - California"
  const partial = texts
    .map((t, i) => (wanted.some((w) => w.length > 2 && (t.startsWith(`${w} `) || t.endsWith(` ${w}`))) ? i : -1))
    .filter((i) => i >= 0);
  return partial.length === 1 ? partial[0] : null;
}

/**
 * The option that is this place, for city and location pickers whose options
 * read "San Francisco, California, United States": it starts with the city and,
 * when a region is known, names it (either spelling). Several matches: the
 * first, since place search lists the best match first.
 */
export function placeOption(options: string[], city: string | null, region: string | null): number | null {
  if (!city) return null;
  const c = norm(city);
  const regions = region ? spellings(region) : [];
  const texts = options.map(norm);
  const hit = texts.findIndex(
    (t) => (t === c || t.startsWith(`${c} `)) && (regions.length === 0 || regions.some((r) => ` ${t} `.includes(` ${r} `))),
  );
  return hit >= 0 ? hit : null;
}
