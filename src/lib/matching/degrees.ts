/**
 * Degree subjects: what a posting asks a degree to be IN, and what the
 * résumé's degree is in.
 *
 * Until this existed the checklist compared degree LEVEL only. "Bachelor's in
 * Business, Finance, IT/Data, or Engineering" against a résumé with a
 * bachelor's in something else showed a green "Bachelor's" row (right level)
 * and a grey "add it if you have it" row (field never checked), so the job
 * kept scoring 84 for someone without the degree it asked for.
 *
 * Pure, and deliberately deterministic: the résumé's subject is read from its
 * text with patterns, so every existing résumé gets it without being parsed
 * again, and the card and the scorer read the same answer.
 */

import type { RequirementRow } from './requirements';

const LEVEL_RANK: Record<string, number> = {
  highschool: 1,
  associates: 2,
  bachelors: 3,
  masters: 4,
  phd: 5,
};

const LEVEL_LABEL: Record<string, string> = {
  associates: "an associate's",
  bachelors: "a bachelor's",
  masters: "a master's",
  phd: 'a doctorate',
};

// ---------------------------------------------------------------- the ask

export interface DegreeAsk {
  /** The level the posting asks for, when the label says one. */
  level: string | null;
  /** Subjects the posting names, lowercased. Empty when it names none. */
  fields: string[];
  /** "or related field", "or equivalent": a different subject isn't a miss. */
  relatedOk: boolean;
}

const DEGREE_WORD = /\b(bachelor'?s?|master'?s?|ph\.?\s?d|doctorate|doctoral|associate'?s|degree|b\.?\s?[as]\.?|bsc|bba|m\.?\s?[as]\.?|msc|mba)\b/i;

/** Words in a field list that name no subject. */
const FIELD_FILLER = new Set([
  'a', 'an', 'the', 'or', 'and', 'in', 'of', 'related', 'field', 'fields', 'equivalent', 'similar',
  'area', 'areas', 'discipline', 'disciplines', 'degree', 'degrees', 'relevant', 'other', 'etc',
  'experience', 'preferred', 'required', 'plus', 'study', 'major', 'concentration',
]);

function askedLevel(label: string): string | null {
  const l = label.toLowerCase();
  if (/\b(ph\.?\s?d|doctorate|doctoral)\b/.test(l)) return 'phd';
  if (/\b(master'?s?|mba|m\.?\s?s\.?|msc|m\.?\s?a\.?)\b/.test(l)) return 'masters';
  if (/\b(bachelor'?s?|b\.?\s?[as]\.?|bsc|bba|undergraduate)\b/.test(l)) return 'bachelors';
  if (/\bassociate'?s\b/.test(l)) return 'associates';
  return null;
}

/**
 * Whether a requirement label asks for a degree, and if so what kind.
 * Null for anything else ("3+ years experience", "SQL").
 */
export function parseDegreeAsk(label: string): DegreeAsk | null {
  if (!DEGREE_WORD.test(label)) return null;
  // "Degree" in the sense of extent ("a high degree of autonomy") isn't one.
  if (/\bdegree of\b/i.test(label) && !askedLevel(label)) return null;

  const relatedOk = /\b(related|equivalent|similar|relevant)\b/i.test(label);
  const subjectPart =
    // "Bachelor's in X" (and "Bachelor of Science in X": "in" wins over "of")
    label.match(/\bin\s+(.+)$/i)?.[1] ??
    // "Master of Public Policy"
    label.match(/\b(?:master|bachelor|doctor)\s+of\s+(?:arts\s+|science\s+)?(.+)$/i)?.[1] ??
    // "Engineering degree", "STEM degree required"
    label
      .match(/^(.*?)\s+degree\b/i)?.[1]
      ?.replace(/\b(bachelor'?s?|master'?s?|associate'?s|undergraduate|graduate|4[- ]year|a|an)\b/gi, ' ')
      .trim() ??
    '';
  const fields = subjectPart
    .replace(/\(.*?\)/g, ' ')
    .split(/,|\/|\bor\b|\band\b|&|;/i)
    .map((f) =>
      f
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w && !FIELD_FILLER.has(w))
        .join(' ')
        .trim(),
    )
    .filter((f) => f.length > 1);

  return { level: askedLevel(label), fields, relatedOk };
}

// ---------------------------------------------------------------- the résumé

/** Ends a subject: punctuation, a dash, a date, or the school. */
const FIELD_END = /[\n,;|()•·]| - | – | — |\s(?:from|at|with|minor|concentration|emphasis|cum|magna|summa|gpa|honors|expected)\b|\d/i;

function cleanField(raw: string): string | null {
  const cut = raw.split(FIELD_END)[0].trim().toLowerCase();
  const words = cut.split(/\s+/).filter(Boolean).slice(0, 5);
  const field = words.join(' ').replace(/[.:]+$/, '').trim();
  return field.length >= 3 && !FIELD_FILLER.has(field) ? field : null;
}

/**
 * The subjects of the degrees a résumé lists, lowercased: ["political
 * science", "business administration"]. Empty when none can be read, which
 * the caller treats as "can't tell", never as "no degree".
 */
export function degreeFieldsFrom(resumeText: string | null | undefined): string[] {
  if (!resumeText) return [];
  const found = new Set<string>();

  // "Bachelor of Arts in Political Science", "Master's degree in Finance",
  // "Bachelor's, Economics".
  const spelled = /\b(?:bachelor|master)(?:'s|s)?(?:\s+of\s+(?:arts|science|fine arts|business administration|engineering|public administration|social work))?(?:\s+degree)?\s*(?:in|,|:|-|–)\s*([^\n]{3,80})/gi;
  for (const m of resumeText.matchAll(spelled)) {
    const f = cleanField(m[1]);
    if (f) found.add(f);
  }

  // "B.A. Political Science", "B.S., Data Science", "BS in Computer Science".
  // Case-insensitive, because the scorer reads a lowercased copy of the
  // résumé and the card reads the original: both must find the same subject.
  // Undotted two-letter forms only count before "in", so "as" and "ms" in
  // ordinary prose never match.
  const dotted = /\b(?:b\.\s?a\.|b\.\s?s\.|m\.\s?a\.|m\.\s?s\.|bsc|msc)[\s,:–-]+(?:in\s+)?([a-z][^\n]{2,80})/gi;
  for (const m of resumeText.matchAll(dotted)) {
    const f = cleanField(m[1]);
    if (f) found.add(f);
  }
  const undotted = /\b(?:ba|bs|ma|ms)\s+in\s+([a-z][^\n]{2,80})/gi;
  for (const m of resumeText.matchAll(undotted)) {
    const f = cleanField(m[1]);
    if (f) found.add(f);
  }

  // Degrees whose name is the subject.
  if (/\bm\.?b\.?a\b|master of business administration/i.test(resumeText)) found.add('business administration');
  if (/\bb\.?b\.?a\b|bachelor of business administration/i.test(resumeText)) found.add('business administration');
  if (/\bm\.?p\.?a\b|master of public administration/i.test(resumeText)) found.add('public administration');

  return [...found];
}

// ---------------------------------------------------------------- matching

/**
 * Other names for the same subject. A posting's "IT" is met by an
 * "Information Systems" degree, its "Business" by an MBA.
 */
const SUBJECT_ALIASES: Record<string, string[]> = {
  it: ['information technology', 'information systems', 'computer', 'mis'],
  mis: ['information systems', 'information technology'],
  cs: ['computer science', 'computer engineering', 'software'],
  'computer science': ['computer', 'software'],
  business: ['business', 'management', 'commerce', 'mba'],
  'business administration': ['business', 'management', 'mba'],
  finance: ['finance', 'financial', 'accounting', 'economics'],
  accounting: ['accounting', 'accountancy'],
  data: ['data', 'statistics', 'analytics', 'mathematics'],
  'data science': ['data', 'statistics', 'analytics'],
  engineering: ['engineering'],
  economics: ['economics', 'economic'],
  math: ['mathematics', 'math', 'statistics'],
  mathematics: ['mathematics', 'math', 'statistics'],
  stem: ['science', 'engineering', 'mathematics', 'math', 'computer', 'technology', 'statistics', 'physics', 'chemistry', 'biology'],
  'public policy': ['public policy', 'public administration', 'political science', 'policy'],
  'public administration': ['public administration', 'public policy'],
  'social work': ['social work'],
  communications: ['communication', 'communications', 'journalism'],
  marketing: ['marketing'],
  'human resources': ['human resources', 'organizational', 'industrial'],
  hr: ['human resources'],
};

function wordIn(haystack: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}`, 'i').test(haystack);
}

/** Whether any of the résumé's subjects satisfies any subject the posting names. */
export function subjectMatches(asked: readonly string[], have: readonly string[]): boolean {
  for (const ask of asked) {
    const terms = new Set([ask, ...(SUBJECT_ALIASES[ask] ?? [])]);
    // A multi-word ask also matches on its first word when that word is a
    // subject in its own right ("engineering management" -> engineering).
    for (const h of have) {
      for (const t of terms) if (wordIn(h, t)) return true;
    }
  }
  return false;
}

/** "political science and business administration" for display. */
function listFields(fields: readonly string[]): string {
  return fields.length <= 1 ? (fields[0] ?? '') : `${fields.slice(0, -1).join(', ')} and ${fields[fields.length - 1]}`;
}

/**
 * The checklist row for a degree requirement, checked for level AND subject.
 *
 * Unknown (not unmet) whenever the résumé doesn't say enough to tell: no
 * degree found, or no subject readable. A different subject is a miss unless
 * the posting accepts related fields or equivalent experience, in which case
 * it's unknown: the candidate may well argue their subject is related.
 */
export function degreeRow(
  label: string,
  ask: DegreeAsk,
  candidateLevel: string | null,
  candidateFields: readonly string[],
  equivalentOk = false,
): RequirementRow {
  const relatedOk = ask.relatedOk || equivalentOk;
  const haveRank = candidateLevel ? (LEVEL_RANK[candidateLevel] ?? 0) : 0;
  const askRank = ask.level ? (LEVEL_RANK[ask.level] ?? 0) : 0;

  if (askRank > 0 && haveRank > 0 && haveRank < askRank) {
    return relatedOk
      ? { label, status: 'unknown', reason: 'the posting accepts equivalent experience' }
      : {
          label,
          status: 'unmet',
          reason: `asks for ${LEVEL_LABEL[ask.level ?? ''] ?? 'a higher degree'}; your résumé shows ${LEVEL_LABEL[candidateLevel ?? ''] ?? 'a lower one'}`,
        };
  }

  if (ask.fields.length === 0) {
    if (haveRank === 0) return { label, status: 'unknown', reason: 'no degree found on your résumé' };
    return { label, status: 'met', reason: `your résumé shows ${LEVEL_LABEL[candidateLevel ?? ''] ?? 'a degree'}` };
  }

  if (candidateFields.length === 0) {
    return {
      label,
      status: 'unknown',
      reason: haveRank === 0 ? 'no degree found on your résumé' : "we couldn't read your degree's subject from your résumé",
    };
  }

  if (subjectMatches(ask.fields, candidateFields)) {
    return { label, status: 'met', reason: `your degree is in ${listFields(candidateFields)}` };
  }

  return relatedOk
    ? {
        label,
        status: 'unknown',
        reason: `your degree is in ${listFields(candidateFields)}; the posting also accepts related fields`,
      }
    : { label, status: 'unmet', reason: `your degree is in ${listFields(candidateFields)}` };
}

// ---------------------------------------------------------------- not qualifications

/**
 * Requirements about the right to work rather than ability to do the job.
 * Shown on the card, never counted in the score: they're paperwork, and the
 * sponsorship deal-breaker already handles them.
 */
export function isWorkAuthorization(label: string): boolean {
  return /\b(work authori[sz]ation|authori[sz]ed to work|right to work|eligib\w* to work|visa|sponsorship|citizenship|u\.?s\.? citizen|green card|permanent resident)\b/i.test(
    label,
  );
}
