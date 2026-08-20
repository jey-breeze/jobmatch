/**
 * Deterministic facts pulled from a posting's own text.
 *
 * These are the hard filters a search needs — education, experience,
 * sponsorship, travel, employment type — and every one of them is regular
 * enough in real postings to read with patterns. Doing it deterministically
 * rather than with an LLM is not just cheaper across 100k+ rows: it is
 * testable, reproducible, and cannot hallucinate a requirement a posting never
 * stated. The fuzzy work (skill taxonomies, industry classification) is a
 * separate, paid pass.
 *
 * Every field distinguishes "the posting says no" from "the posting doesn't
 * say". That distinction is the whole point: a job that never mentions visa
 * sponsorship is not a job that refuses it, and collapsing the two would
 * silently hide thousands of viable roles from the people who most need them.
 *
 * Patterns were written against real text sampled from the corpus, not from
 * imagination — including the traps that text contains (see the tests).
 */

import { inferJobSeniority } from '@/lib/matching/features';
import type { SeniorityLevel } from '@/lib/types';

export const EDUCATION_LEVELS = ['associates', 'bachelors', 'masters', 'phd'] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

export type Sponsorship = 'offered' | 'not_offered' | 'unstated';
export type EmploymentType = 'full_time' | 'contract' | 'internship' | 'unstated';

export interface JobFacts {
  /** Highest degree the posting actually REQUIRES. Null when none is required. */
  educationLevel: EducationLevel | null;
  /** "or equivalent experience" — the degree is stated but not a hard gate. */
  educationEquivalentOk: boolean;
  yearsExperienceMin: number | null;
  seniorityLevel: SeniorityLevel | null;
  sponsorship: Sponsorship;
  travelRequired: boolean;
  employmentType: EmploymentType;
}

export const EMPTY_JOB_FACTS: JobFacts = {
  educationLevel: null,
  educationEquivalentOk: false,
  yearsExperienceMin: null,
  seniorityLevel: null,
  sponsorship: 'unstated',
  travelRequired: false,
  employmentType: 'unstated',
};

// ------------------------------------------------------------------ education

const EDUCATION_RANK: Record<EducationLevel, number> = {
  associates: 1,
  bachelors: 2,
  masters: 3,
  phd: 4,
};

// Apostrophes in real postings are as often curly as straight, and "Bachelor
// degree" appears without one at all.
const AP = "['’]?s?";

/**
 * Degrees, split by how ambiguous the token is.
 *
 * Spelled-out forms and "MBA" are unmistakable. Bare abbreviations are not:
 * "MS" is Microsoft far more often than it is a Master of Science ("MS Office",
 * "MS Excel", "MS Teams"), and "MA" is Massachusetts. Reading those as a
 * graduate degree would gate a job on a Master's because the posting mentioned
 * Word — hiding it from the people who actually qualify. So abbreviations only
 * count with degree-shaped context after them: "MS in Statistics", "BS/MS",
 * "MS or PhD", "M.S. degree".
 */
const DEGREE_CONTEXT = String.raw`(?=\s*(?:degree|in\s+[A-Za-z]|\/|\s+or\s+|,?\s*\())`;

const DEGREE_PATTERNS: { level: EducationLevel; re: RegExp }[] = [
  { level: 'phd', re: new RegExp(String.raw`\b(ph\.?\s?d|doctorate|doctoral)\b`, 'i') },
  // "Master" alone is not a degree: real postings list "Master of Priorities"
  // and "Master of your craft" as personality traits. The spelled-out form
  // needs degree context just as the abbreviations do.
  {
    level: 'masters',
    re: new RegExp(
      String.raw`\b(mba\b|m\.b\.a\.|master${AP}\b${DEGREE_CONTEXT}|master${AP}\s+of\s+(?:science|arts|business|engineering|education|fine\s+arts|public|laws|social\s+work|architecture|philosophy))`,
      'i',
    ),
  },
  {
    level: 'masters',
    re: new RegExp(String.raw`\b(m\.?s\.?c?|m\.?a\.?)(?![A-Za-z])` + DEGREE_CONTEXT, 'i'),
  },
  {
    level: 'bachelors',
    re: new RegExp(
      String.raw`\b(undergraduate degree|bachelor${AP}\b${DEGREE_CONTEXT}|bachelor${AP}\s+of\s+(?:science|arts|business|engineering|fine\s+arts))`,
      'i',
    ),
  },
  {
    level: 'bachelors',
    re: new RegExp(String.raw`\b(b\.?s\.?c?|b\.?a\.?)(?![A-Za-z])` + DEGREE_CONTEXT, 'i'),
  },
  { level: 'associates', re: new RegExp(String.raw`\b(associate${AP}\s+degree)\b`, 'i') },
];

/** Words that turn a stated degree into a nice-to-have. */
const PREFERRED_RE = /\b(preferred|a plus|nice to have|desirable|ideally|bonus|advantageous)\b/i;

/**
 * Section headers, which sit BEFORE the degree they govern.
 *
 * A posting that lists "NICE TO HAVE: - PhD degree" states the PhD in a clause
 * containing no preference word at all — the qualifier is the heading above it.
 * Reading only the clause marks that PhD required and hides the job from every
 * candidate without a doctorate the employer never actually wanted.
 */
const PREFERRED_HEADING_RE =
  /\b(nice[-\s]to[-\s]haves?|preferred\s+(?:qualifications?|skills?|experience)|bonus\s+points|pluses|desired\s+qualifications?|good\s+to\s+have)\b/gi;
const REQUIRED_HEADING_RE =
  /\b(minimum\s+(?:qualifications?|requirements?)|required\s+(?:qualifications?|skills?)|requirements?:|qualifications?:|what\s+you(?:'|’)?ll\s+need|must\s+have)\b/gi;

/**
 * Whether the nearest section heading above `index` marks a preference.
 *
 * Compares the last preferred-style heading against the last required-style
 * one; whichever is closer governs the mention.
 */
function underPreferredHeading(text: string, index: number): boolean {
  const before = text.slice(0, index);
  const last = (re: RegExp): number => {
    const global = new RegExp(re.source, 'gi');
    let pos = -1;
    let m: RegExpExecArray | null;
    while ((m = global.exec(before)) !== null) pos = m.index;
    return pos;
  };
  const preferred = last(PREFERRED_HEADING_RE);
  if (preferred === -1) return false;
  return preferred > last(REQUIRED_HEADING_RE);
}
/** "or equivalent experience" — the degree stops being a gate. */
const EQUIVALENT_RE =
  /\b(or\s+equivalent|equivalent\s+(?:practical\s+)?experience|in\s+lieu\s+of\s+a?\s*degree|or\s+comparable\s+experience)\b/i;

/**
 * Every degree mentioned, with where it appears.
 *
 * Collected across all levels first so each mention's clause can be cut at the
 * NEXT mention. Without that, "Bachelor's degree in related field, Master's
 * degree preferred" reads as one clause containing "preferred", the Bachelor's
 * is discarded along with the Master's, and a job requiring only a Bachelor's
 * looks like it requires no degree at all.
 */
function degreeMentions(text: string): { level: EducationLevel; index: number }[] {
  const found: { level: EducationLevel; index: number }[] = [];

  for (const { level, re } of DEGREE_PATTERNS) {
    const global = new RegExp(re.source, 'gi');
    let match: RegExpExecArray | null;
    while ((match = global.exec(text)) !== null) {
      found.push({ level, index: match.index });
    }
  }

  return found.sort((a, b) => a.index - b.index);
}

/**
 * The clause a mention owns — from the mention to whichever comes first: the
 * next sentence break, or the next degree mentioned.
 *
 * Required-vs-preferred has to be judged per clause, not per document: a single
 * sentence routinely states both ("Bachelor's degree required; Master's degree
 * preferred"), and reading the document as a whole would mark the Master's as
 * required and hide the job from everyone without one.
 */
function clauseFor(text: string, index: number, nextIndex: number): string {
  const limit = Math.min(nextIndex, index + 200, text.length);
  const rest = text.slice(index, limit);
  const end = rest.search(/[.;\n\r]|\s•/);
  return end === -1 ? rest : rest.slice(0, end);
}

export function extractEducation(text: string): {
  level: EducationLevel | null;
  equivalentOk: boolean;
} {
  if (!text) return { level: null, equivalentOk: false };

  const mentions = degreeMentions(text);
  let best: EducationLevel | null = null;
  let equivalentOk = false;

  // Degrees offered as alternatives — "MS or PhD", "BS/MS" — mean the LOWER one
  // is enough. Taking the higher would overstate the bar and hide the job from
  // candidates the posting would in fact accept, so each run of alternatives
  // collapses to its minimum before competing with the rest of the document.
  let groupMin: EducationLevel | null = null;

  const flush = () => {
    if (groupMin && (!best || EDUCATION_RANK[groupMin] > EDUCATION_RANK[best])) best = groupMin;
    groupMin = null;
  };

  for (let i = 0; i < mentions.length; i++) {
    const { level, index } = mentions[i];
    const nextIndex = mentions[i + 1]?.index ?? text.length;
    const clause = clauseFor(text, index, nextIndex);

    if (PREFERRED_RE.test(clause) || underPreferredHeading(text, index)) {
      flush();
      continue; // stated, but not required
    }

    if (EQUIVALENT_RE.test(clause)) equivalentOk = true;

    groupMin = !groupMin || EDUCATION_RANK[level] < EDUCATION_RANK[groupMin] ? level : groupMin;

    // The gap to the next mention decides whether it's an alternative or a new
    // statement: "MS or PhD" sits inside a few characters, a separate sentence
    // does not.
    const gap = text.slice(index, nextIndex);
    const isAlternative = /\b(or)\b|\//.test(gap) && gap.length <= 30;
    if (!isAlternative) flush();
  }
  flush();

  return { level: best, equivalentOk };
}

// ----------------------------------------------------------------- experience

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
};

/**
 * "N years of experience", in the shapes postings actually use:
 *   10 years of experience · 7 – 10 years · 3-5 years · 20+ years
 *   Minimum 5 years · Minimum of seven years · 2+ years in customer service
 *
 * A range takes its LOW end: "7 – 10 years" means seven will do.
 */
const YOE_RE = new RegExp(
  String.raw`\b(\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')})\s*` +
    String.raw`(?:\+|\s*[-–—]\s*\d{1,2})?\s*` +
    String.raw`(?:\+\s*)?years?\b`,
  'i',
);

/** Only count a figure that is actually about experience. */
const YOE_CONTEXT_RE =
  /\b(experience|exp\.|background|working|practice|track record|in\s+(?:a|an)\b)/i;

export function extractYearsExperience(text: string): number | null {
  if (!text) return null;

  const global = new RegExp(YOE_RE.source, 'gi');
  let match: RegExpExecArray | null;

  while ((match = global.exec(text)) !== null) {
    // The context word sits on either side in real postings — "5 years of
    // experience" puts it after, "Experience: 2+ years in customer service"
    // puts it before. Look both ways, but keep the leading window short so an
    // unrelated earlier sentence can't qualify a figure like "founded 12 years
    // ago".
    const before = text.slice(Math.max(0, match.index - 40), match.index);
    const after = text.slice(match.index, match.index + 90);
    if (!YOE_CONTEXT_RE.test(after) && !YOE_CONTEXT_RE.test(before)) continue;

    const raw = match[1].toLowerCase();
    const value = NUMBER_WORDS[raw] ?? Number.parseInt(raw, 10);
    if (!Number.isFinite(value) || value <= 0 || value > 50) continue;

    // First qualifying mention wins: postings lead with the headline
    // requirement and qualify it afterwards ("4+ years … including at least
    // 1 year in X"), so the first figure is the real bar.
    return value;
  }

  return null;
}

// ---------------------------------------------------------------- sponsorship

const NO_SPONSORSHIP_RE =
  /\b(unable\s+to\s+sponsor|cannot\s+sponsor|not\s+(?:be\s+)?(?:able\s+to\s+)?sponsor|no\s+(?:visa\s+)?sponsorship|sponsorship\s+is\s+not\s+available|do(?:es)?\s+not\s+(?:offer|provide)\s+sponsorship|without\s+sponsorship)\b/i;

const SPONSORSHIP_OFFERED_RE =
  /\b(sponsorship\s+(?:is\s+)?available|will\s+sponsor|we\s+sponsor|visa\s+sponsorship\s+(?:is\s+)?(?:offered|provided|available)|offer\s+(?:visa\s+)?sponsorship|happy\s+to\s+sponsor)\b/i;

export function extractSponsorship(text: string): Sponsorship {
  if (!text) return 'unstated';
  // A refusal wins over an offer: postings that mention both are almost always
  // "we sponsor X but not Y", and the safer reading is the restrictive one.
  if (NO_SPONSORSHIP_RE.test(text)) return 'not_offered';
  if (SPONSORSHIP_OFFERED_RE.test(text)) return 'offered';
  return 'unstated';
}

// --------------------------------------------------------------------- travel

/**
 * Travel, including the shapes the scorer's own deal-breaker pattern misses.
 *
 * "available to work on projects at various, unanticipated sites throughout the
 * United States" is unambiguously a travel requirement and matched nothing
 * before; so did the very common "Ability to travel".
 */
const TRAVEL_RE =
  /\b(travel\s+(?:up\s+to\s+)?\d{1,3}\s*%|\d{1,3}\s*%\s+travel|willing(?:ness)?\s+to\s+travel|abilit(?:y|ies)\s+to\s+travel|able\s+to\s+travel|frequent\s+travel|extensive\s+travel|travel\s+(?:is\s+)?required|requires?\s+travel|unanticipated\s+sites|various\s+(?:client\s+)?sites|client\s+sites\s+throughout)\b/i;

export function extractTravelRequired(text: string): boolean {
  if (!text) return false;
  return TRAVEL_RE.test(text);
}

// ------------------------------------------------------------ employment type

const INTERNSHIP_RE = /\b(internship|intern\s+(?:position|role|program)|co-?op\s+program)\b/i;
const CONTRACT_RE =
  /\b(contract(?:or)?\s+(?:position|role|only|basis)|1099|fixed[-\s]term|temporary\s+(?:position|contract)|c2c\b)\b/i;
const FULL_TIME_RE = /\b(full[-\s]time|permanent\s+(?:position|role)|fte\b)\b/i;

export function extractEmploymentType(text: string): EmploymentType {
  if (!text) return 'unstated';
  // Most specific first: an internship posting often also says "full-time".
  if (INTERNSHIP_RE.test(text)) return 'internship';
  if (CONTRACT_RE.test(text)) return 'contract';
  if (FULL_TIME_RE.test(text)) return 'full_time';
  return 'unstated';
}

// ----------------------------------------------------------------------- all

/**
 * Every deterministic fact for a posting. Reads title + description; the title
 * carries seniority and often the employment type.
 */
export function extractJobFacts(job: {
  title: string;
  description?: string | null;
}): JobFacts {
  const text = `${job.title}\n${job.description ?? ''}`;
  const education = extractEducation(text);

  return {
    educationLevel: education.level,
    educationEquivalentOk: education.equivalentOk,
    yearsExperienceMin: extractYearsExperience(text),
    seniorityLevel: inferJobSeniority(job.title),
    sponsorship: extractSponsorship(text),
    travelRequired: extractTravelRequired(text),
    employmentType: extractEmploymentType(text),
  };
}
