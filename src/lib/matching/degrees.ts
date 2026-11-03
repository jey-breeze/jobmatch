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
  /**
   * The level the posting asks for, when the label says one. The LOWEST level
   * it names: "BS or MS" is satisfied by a bachelor's.
   */
  level: string | null;
  /** Subjects the posting names, lowercased. Empty when it names none. */
  fields: string[];
  /**
   * "or related field", "or similar": a different subject still counts when it
   * is clearly related (see RELATED_SUBJECTS). An unrelated one is a miss.
   */
  relatedOk: boolean;
  /**
   * "or equivalent experience": the degree is stated but not a gate. Missing
   * it reads as unclear rather than a miss, since experience can stand in.
   */
  equivalentOk: boolean;
}

const DEGREE_WORD = /\b(bachelor'?s?|master'?s?|ph\.?\s?d|doctorate|doctoral|associate'?s|degree|b\.?\s?[as]\.?|bsc|bba|m\.?\s?[as]\.?|msc|mba)\b/i;

/** Words in a field list that name no subject. */
const FIELD_FILLER = new Set([
  'a', 'an', 'the', 'or', 'and', 'in', 'of', 'related', 'field', 'fields', 'equivalent', 'similar',
  'area', 'areas', 'discipline', 'disciplines', 'degree', 'degrees', 'relevant', 'other', 'etc',
  'experience', 'preferred', 'required', 'plus', 'study', 'major', 'concentration',
]);

/**
 * The level a degree ask sets as its bar: the LOWEST one it names.
 *
 * It used to check for a master's first and stop, so "BS or MS in Computer
 * Science" read as "master's required" and failed everyone with the
 * bachelor's the posting accepts. "Bachelor's required, master's preferred"
 * resolves the same way, which is also right: the bar is the bachelor's.
 */
function askedLevel(label: string): string | null {
  const l = label.toLowerCase();
  if (/\bassociate'?s\b/.test(l)) return 'associates';
  if (/\b(bachelor'?s?|b\.?\s?[as]\.?|bsc|bba|undergraduate)\b/.test(l)) return 'bachelors';
  if (/\b(master'?s?|mba|m\.?\s?s\.?|msc|m\.?\s?a\.?)\b/.test(l)) return 'masters';
  if (/\b(ph\.?\s?d|doctorate|doctoral)\b/.test(l)) return 'phd';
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

  const relatedOk = /\b(related|similar|relevant|comparable|allied)\b/i.test(label);
  const equivalentOk = /\bequivalent\b/i.test(label);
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

  return { level: askedLevel(label), fields, relatedOk, equivalentOk };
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

// ---------------------------------------------------------------- the résumé's degrees

/**
 * One degree on the résumé: its level, its subject, and whether it's done.
 *
 * Level and subject are kept TOGETHER. Checking them separately let a
 * bachelor's in Computer Science plus an MBA "meet" a master's in Computer
 * Science: the level came from one degree and the subject from the other.
 */
export interface ResumeDegree {
  /** bachelors, masters, phd, associates; null when the line names none. */
  level: string | null;
  /** The subject, lowercased; null when it can't be read. */
  field: string | null;
  /** Still being earned ("MBA candidate", "expected 2027", "2024 – present"). */
  inProgress: boolean;
}

const DEGREE_TOKEN = new RegExp(
  String.raw`\b(?:` +
    // 1: doctorate
    String.raw`(ph\.?\s?d\.?|doctorate|doctor of philosophy)` +
    // 2: master's, including degrees whose name is the subject
    String.raw`|(master(?:['’]s|s)?(?:\s+of\s+(?:arts|science|fine arts|business administration|public administration|public policy|public health|social work|education|engineering|laws))?|m\.\s?a\.|m\.\s?s\.|msc|m\.?b\.?a\.?|m\.?p\.?a\.?|m\.?p\.?p\.?|(?:ma|ms)(?=\s+in\b))` +
    // 3: bachelor's
    String.raw`|(bachelor(?:['’]s|s)?(?:\s+of\s+(?:arts|science|fine arts|business administration|engineering|applied science|social work))?|b\.\s?a\.|b\.\s?s\.|bsc|b\.?b\.?a\.?|(?:ba|bs)(?=\s+in\b))` +
    // 4: associate's
    String.raw`|(associate(?:['’]s|s)?(?:\s+of\s+(?:arts|science|applied science))?(?=\s+(?:degree|in|of)\b))` +
    String.raw`)(?![a-z])`,
  'gi',
);

/** The same pattern, for a yes or no test (a global regex keeps state). */
const ONE_DEGREE_TOKEN = new RegExp(DEGREE_TOKEN.source, 'i');

/** Degree names that are their own subject. */
function subjectInName(token: string): string | null {
  const t = token.toLowerCase().replace(/[.\s]/g, '');
  if (t === 'mba' || t === 'bba' || /businessadministration$/.test(t)) return 'business administration';
  if (t === 'mpa' || /publicadministration$/.test(t)) return 'public administration';
  if (t === 'mpp' || /publicpolicy$/.test(t)) return 'public policy';
  if (/publichealth$/.test(t)) return 'public health';
  if (/socialwork$/.test(t)) return 'social work';
  if (/ofeducation$/.test(t)) return 'education';
  if (/ofengineering$/.test(t)) return 'engineering';
  if (/oflaws$/.test(t)) return 'law';
  return null;
}

/** Words that follow a degree name but aren't its subject. */
const NOT_A_SUBJECT = /^(candidate|program|programme|student|degree|university|college|school|institute|academy|expected|anticipated|in progress|pursuing|from|at|with|honors|cum|magna|summa|gpa)\b/;

const IN_PROGRESS = /\b(candidate|expected|anticipated|in progress|pursuing|currently enrolled|ongoing|in-progress)\b|\b(?:19|20)\d\d\s*[–—-]\s*(?:present|current|now|today)\b/i;

function futureYear(line: string, now: Date): boolean {
  const thisYear = now.getFullYear();
  for (const m of line.matchAll(/\b(19|20)\d\d\b/g)) {
    if (Number(m[0]) > thisYear) return true;
  }
  return false;
}

/**
 * Every degree the résumé lists, read line by line. Works on the original
 * text and the lowercased copy scoring uses alike.
 *
 * Empty when none can be read; callers treat that as "can't tell", never as
 * "no degree".
 */
export function degreesFrom(resumeText: string | null | undefined, now: Date = new Date()): ResumeDegree[] {
  if (!resumeText) return [];
  const lines = resumeText.split(/\r?\n/);
  const out: ResumeDegree[] = [];
  const seen = new Set<string>();

  lines.forEach((line, i) => {
    const matches = [...line.matchAll(DEGREE_TOKEN)];
    if (matches.length === 0) return;

    // A graduation date often sits on the next line. Read it too, unless that
    // line is another degree.
    const next = lines[i + 1] ?? '';
    const context = ONE_DEGREE_TOKEN.test(next) ? line : `${line} ${next}`;
    const inProgress = IN_PROGRESS.test(context) || futureYear(context, now);

    for (const m of matches) {
      const level = m[1] ? 'phd' : m[2] ? 'masters' : m[3] ? 'bachelors' : m[4] ? 'associates' : null;
      const token = m[0];
      const rest = line
        .slice((m.index ?? 0) + token.length)
        .replace(/^\s*(?:degree\s*)?(?:\bin\b|[,:–—-])?\s*/i, '');
      const read = cleanField(rest);
      const field = subjectInName(token) ?? (read && !NOT_A_SUBJECT.test(read) ? read : null);

      const key = `${level}|${field}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ level, field, inProgress });
    }
  });

  // A degree read with no subject is dropped when the same level was also
  // read with one: it's the same degree, written twice.
  return out.filter((d) => d.field !== null || !out.some((o) => o !== d && o.level === d.level && o.field !== null));
}

/** The highest FINISHED degree level, or null when none can be read. */
export function highestCompletedLevel(degrees: readonly ResumeDegree[]): string | null {
  let best: string | null = null;
  for (const d of degrees) {
    if (d.inProgress || !d.level) continue;
    if (!best || (LEVEL_RANK[d.level] ?? 0) > (LEVEL_RANK[best] ?? 0)) best = d.level;
  }
  return best;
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

/**
 * Subjects that count as "related" when a posting accepts related fields.
 *
 * Deliberately conservative: only pairings a hiring manager would wave
 * through without an argument. Anything not listed is a different subject,
 * so "Engineering or related" is not met by Political Science.
 */
const RELATED_SUBJECTS: Record<string, string[]> = {
  engineering: ['physics', 'computer science', 'mathematics', 'applied science', 'robotics', 'mechatronics'],
  'computer science': ['computer engineering', 'software', 'information systems', 'information technology', 'data science', 'mathematics', 'electrical engineering', 'informatics'],
  cs: ['computer engineering', 'software', 'information systems', 'data science', 'mathematics', 'informatics'],
  'information technology': ['computer science', 'information systems', 'computer engineering', 'informatics'],
  it: ['computer science', 'computer engineering', 'informatics'],
  'information systems': ['computer science', 'information technology', 'informatics'],
  'data science': ['statistics', 'mathematics', 'computer science', 'economics', 'analytics'],
  data: ['statistics', 'mathematics', 'computer science', 'economics'],
  statistics: ['mathematics', 'data science', 'economics', 'biostatistics'],
  mathematics: ['statistics', 'physics', 'computer science', 'data science'],
  math: ['statistics', 'physics', 'computer science', 'data science'],
  physics: ['engineering', 'mathematics', 'astronomy'],
  business: ['economics', 'finance', 'accounting', 'marketing', 'management', 'commerce'],
  'business administration': ['economics', 'finance', 'accounting', 'marketing', 'management', 'commerce'],
  finance: ['business', 'economics', 'accounting', 'mathematics'],
  accounting: ['finance', 'business'],
  economics: ['finance', 'business', 'mathematics', 'statistics'],
  marketing: ['business', 'communications', 'advertising'],
  communications: ['journalism', 'marketing', 'public relations', 'english'],
  'public policy': ['public administration', 'political science', 'economics'],
  'public administration': ['public policy', 'political science'],
  'political science': ['public policy', 'public administration', 'international relations', 'government'],
  'public health': ['epidemiology', 'health policy', 'health administration', 'nursing'],
  'social work': ['psychology', 'sociology', 'human services', 'counseling'],
  psychology: ['social work', 'sociology', 'counseling', 'neuroscience'],
  'human resources': ['business', 'psychology', 'organizational'],
  biology: ['biochemistry', 'chemistry', 'life sciences', 'molecular'],
  chemistry: ['biochemistry', 'chemical engineering', 'biology'],
  nursing: ['health', 'public health'],
};

function relatedSubject(asked: readonly string[], field: string): boolean {
  for (const ask of asked) {
    for (const r of RELATED_SUBJECTS[ask] ?? []) if (wordIn(field, r)) return true;
  }
  return false;
}

/** How one part of a degree compares: met, missed, or can't tell. */
export type DegreePart = 'met' | 'unmet' | 'unknown';

/** What the card shows for a degree row, beyond the overall status. */
export interface DegreeComparison {
  /** The résumé degree it was judged against, for display. Null: none found. */
  have: string | null;
  /** Level against the posting's bar. Null when the posting names no level. */
  level: DegreePart | null;
  /** Specialty against the posting's subjects. Null when it names none. */
  field: DegreePart | null;
  /** The specialty counted only because the posting accepts related fields. */
  related: boolean;
}

const LEVEL_NAME: Record<string, string> = {
  associates: "Associate's",
  bachelors: "Bachelor's",
  masters: "Master's",
  phd: 'Doctorate',
};

const SMALL_WORDS = new Set(['of', 'and', 'in', 'the', 'for', '&']);

function titleCase(field: string): string {
  return field
    .split(' ')
    .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/** "Bachelor's in Political Science", "Master's in Business Administration (in progress)". */
export function describeDegree(d: ResumeDegree): string {
  const name = d.level ? LEVEL_NAME[d.level] ?? 'Degree' : 'Degree';
  return `${name}${d.field ? ` in ${titleCase(d.field)}` : ''}${d.inProgress ? ' (in progress)' : ''}`;
}

function listSubjects(fields: readonly string[]): string {
  const names = fields.map(titleCase);
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

interface Judged {
  degree: ResumeDegree;
  level: DegreePart | null;
  field: DegreePart | null;
  related: boolean;
  overall: DegreePart;
}

function judge(ask: DegreeAsk, d: ResumeDegree): Judged {
  const askRank = ask.level ? LEVEL_RANK[ask.level] ?? 0 : 0;
  const haveRank = d.level ? LEVEL_RANK[d.level] ?? 0 : 0;

  let level: DegreePart | null;
  if (askRank === 0) level = ask.fields.length > 0 ? null : haveRank > 0 ? 'met' : 'unknown';
  else level = haveRank === 0 ? 'unknown' : haveRank >= askRank ? 'met' : 'unmet';

  let field: DegreePart | null = null;
  let related = false;
  if (ask.fields.length > 0) {
    if (!d.field) field = 'unknown';
    else if (subjectMatches(ask.fields, [d.field])) field = 'met';
    else if (ask.relatedOk && relatedSubject(ask.fields, d.field)) {
      field = 'met';
      related = true;
    } else field = 'unmet';
  }

  const parts = [level, field].filter((p): p is DegreePart => p !== null);
  let overall: DegreePart = parts.includes('unmet') ? 'unmet' : parts.includes('unknown') ? 'unknown' : 'met';
  // Only finished degrees satisfy a requirement.
  if (d.inProgress && overall !== 'unmet') overall = 'unmet';
  return { degree: d, level, field, related, overall };
}

const OVERALL_RANK: Record<DegreePart, number> = { met: 3, unknown: 2, unmet: 1 };

/**
 * The degree that comes closest: met first, then whichever matches more of
 * the ask. So an MBA in progress is what a master's-in-business row shows,
 * not the finished bachelor's in another subject.
 */
function closest(judged: Judged[]): Judged {
  const score = (j: Judged) =>
    OVERALL_RANK[j.overall] * 100 +
    (j.level === 'met' ? 10 : 0) +
    (j.field === 'met' ? 10 : j.field === 'unknown' ? 5 : 0) +
    (j.degree.inProgress ? 0 : 1);
  return judged.reduce((best, j) => (score(j) > score(best) ? j : best));
}

/**
 * The checklist row for a degree requirement: the posting's ask as written,
 * against the résumé degree that comes closest to it, checked for level AND
 * specialty on that same degree.
 *
 * - Only finished degrees satisfy it. One in progress is shown, and misses.
 * - "Or related field" counts a clearly related subject (RELATED_SUBJECTS);
 *   any other subject is a miss.
 * - The right level in the wrong subject is a miss.
 * - "Or equivalent experience" turns a miss into unclear, since experience
 *   can stand in for the degree.
 * - Can't tell (no degree found, or its subject unreadable) is unclear.
 */
export function degreeRow(
  label: string,
  ask: DegreeAsk,
  degrees: readonly ResumeDegree[],
  equivalentOk = false,
): RequirementRow {
  const acceptsExperience = ask.equivalentOk || equivalentOk;

  if (degrees.length === 0) {
    return {
      label,
      status: 'unknown',
      reason: 'no degree found on your résumé',
      degree: { have: null, level: ask.level ? 'unknown' : null, field: ask.fields.length ? 'unknown' : null, related: false },
    };
  }

  const best = closest(degrees.map((d) => judge(ask, d)));
  const have = describeDegree(best.degree);
  const degree: DegreeComparison = { have, level: best.level, field: best.field, related: best.related };

  let reason: string;
  if (best.overall === 'met') {
    reason = best.related ? `your ${have} is in a related field` : `your ${have} matches`;
  } else if (best.degree.inProgress && best.level !== 'unmet' && best.field !== 'unmet') {
    reason = `your ${have.replace(' (in progress)', '')} isn't finished yet`;
  } else if (best.level === 'unmet') {
    reason = `asks for ${LEVEL_LABEL[ask.level ?? ''] ?? 'a higher degree'}; your highest finished degree is ${LEVEL_LABEL[best.degree.level ?? ''] ?? 'lower'}`;
  } else if (best.field === 'unmet') {
    reason = `your degree is in ${titleCase(best.degree.field ?? '')}, not ${listSubjects(ask.fields)}`;
  } else if (best.field === 'unknown') {
    reason = "we couldn't read your degree's specialty from your résumé";
  } else {
    reason = "we couldn't read your degree's level from your résumé";
  }

  const status: DegreePart =
    best.overall === 'unmet' && acceptsExperience ? 'unknown' : best.overall;
  if (status === 'unknown' && best.overall === 'unmet') reason += '; the posting accepts equivalent experience';

  return { label, status, reason, degree };
}

/**
 * The résumé's degrees, with a fallback for text the patterns can't read:
 * the parsed education level, paired with any subjects found the old way.
 */
export function candidateDegrees(
  resumeText: string | null | undefined,
  parsedLevel: string | null,
): ResumeDegree[] {
  const read = degreesFrom(resumeText);
  if (read.length > 0) return read;
  const fields = degreeFieldsFrom(resumeText);
  if (fields.length > 0) return fields.map((field) => ({ level: parsedLevel, field, inProgress: false }));
  return parsedLevel ? [{ level: parsedLevel, field: null, inProgress: false }] : [];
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
