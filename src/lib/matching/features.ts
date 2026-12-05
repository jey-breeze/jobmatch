/**
 * Feature extraction: (job, profile + resume) -> FeatureVector.
 *
 * Every feature is normalized to [0, 1]. Where a signal is genuinely unknown we
 * return a neutral mid value rather than 0 — a missing salary should not look
 * like a bad salary.
 */

import { EDUCATION_RANK, type EducationLevel } from '@/lib/education';
import { areaFromTitle, EXPERIENCE_AREAS, yearsToward, type ExperienceArea } from '@/lib/experience-areas';
import type { PostingRequirement } from '@/lib/jobs/read-posting';
import { namedSkills, skillsCoverageScore } from './skills';
import { parseCountry } from '@/lib/location/country';
import { placeFit } from '@/lib/location/place';
import { qualificationRows, requirementsFit, type RequirementRow } from './requirements';
import { degreesFrom, highestCompletedLevel } from './degrees';
import { NO_SPONSORSHIP_RE } from './sponsorship';
import {
  DEALBREAKERS,
  SENIORITY_RANK,
  type Dealbreaker,
  type FeatureVector,
  type IngestedJob,
  type Job,
  type MatchProfile,
  type RequirementVerdict,
  type SeniorityLevel,
} from '@/lib/types';

type ScorableJob = Pick<
  Job | IngestedJob,
  | 'title'
  | 'company'
  | 'location'
  | 'remote_mode'
  | 'salary_min'
  | 'salary_max'
  | 'description'
  | 'source_type'
  | 'posted_at'
> & {
  // Deterministic facts extracted at ingestion. Optional so a freshly-adapted
  // job (IngestedJob, pre-insert) can still be scored before they exist.
  years_experience_min?: number | null;
  education_level?: EducationLevel | null;
  education_equivalent_ok?: boolean;
  dealbreaker_flags?: readonly Dealbreaker[];
  /** jsonb from `readPosting`, when the job has been read. Narrowed here. */
  requirements?: unknown;
  /**
   * THIS user's AI verdicts on the posting's requirements, attached by the
   * scoring loaders (score.ts) — per user, never stored on the shared job.
   * Absent means word matching decides every requirement.
   */
  user_verdicts?: readonly RequirementVerdict[];
};

const STOPWORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'for', 'to', 'in', 'on', 'at', 'with', 'or',
  'we', 'you', 'our', 'your', 'is', 'are', 'be', 'as', 'by', 'from', 'this',
  'that', 'will', 'have', 'has', 'it', 'its', 'their', 'them',
]);

export function tokenize(input: string | null | undefined): string[] {
  if (!input) return [];
  return input
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, ' ')
    .split(/[\s\-_/]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function tokenSet(input: string | null | undefined): Set<string> {
  return new Set(tokenize(input));
}

/** Share of `needle`'s tokens present in `haystack`. Directional on purpose. */
function coverage(needle: Set<string>, haystack: Set<string>): number {
  if (needle.size === 0) return 0;
  let hits = 0;
  for (const t of needle) if (haystack.has(t)) hits++;
  return hits / needle.size;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

// ---------------------------------------------------------------- seniority

/**
 * Level words, most senior first — the first match wins.
 *
 * This reads the level the TITLE STATES. It never infers one: a title with no
 * level word returns null, and the UI says "not stated" rather than guessing.
 * Deriving a level from `years_experience_min` was considered and rejected —
 * the same column already drives `experience_match`, so a derived
 * `seniority_match` would count one fact twice across two of the four
 * dimensions the job card shows.
 *
 * Words deliberately NOT here, because they name a FUNCTION rather than a
 * level, and mapping them would be a guess that is wrong more often than
 * right:
 *
 *   manager    — "Product Manager", "Account Manager", "Program Manager" are
 *                individual-contributor roles. 396 of the 2,023 unlabelled
 *                titles in one day's ingest; labelling them would be the
 *                single biggest source of wrong answers here.
 *   architect  — "Solutions Architect", "Data Architect", "Cloud Solutions
 *                Architect". REMOVED from `staff`: it was mislabelling 605
 *                open jobs, and because `staff` is tested before `senior` it
 *                also overrode the correctly-stated level in "Senior
 *                Solutions Architect".
 *   fellow     — REMOVED from `principal`. In this index it is overwhelmingly
 *                a training post: "Clinical Fellow", "Education Fellow",
 *                "Athletic Training Fellow", even "Associate Fellow" — the
 *                opposite end of the ladder from the Distinguished-Fellow
 *                sense it was added for. 21 jobs, all wrong.
 *   owner,     — "Product Owner" is an IC role; "Partner" is exec at a firm
 *   partner      and meaningless elsewhere.
 *   supervisor — a people-lead marker, but which rung it maps to varies enough
 *                that any choice is a guess.
 *   L4, III,   — company-specific ladders. L4 does not mean the same thing at
 *   "Analyst 3"  two employers, so a shared mapping cannot be honest.
 */
const SENIORITY_PATTERNS: [SeniorityLevel, RegExp][] = [
  // Before `exec`: the exec pattern's `president` also matches "Vice
  // President", and first-match-wins was labelling all 278 open VP roles as
  // C-suite. Plain "President" still falls through to exec, which is correct.
  ['vp', /\b(vp|s?vp|evp|avp|vice\s+president|head\s+of)\b/],
  ['exec', /\b(chief|c[teofp]o|founder|president)\b/],
  ['director', /\bdirector\b/],
  ['principal', /\b(principal|distinguished)\b/],
  ['staff', /\bstaff\b/],
  // "Lead generation" is a marketing function, not a lead engineer.
  ['senior', /\b(senior|sr\.?|lead(?!\s+generation))\b/],
  ['junior', /\b(junior|jr\.?|entry[-\s]?level|associate|graduate|new\s+grad)\b/],
  ['intern', /\b(intern|internship|trainee|apprentice|co-?op)\b/],
  ['mid', /\b(mid[-\s]?level|intermediate|ii)\b/],
];

export function inferJobSeniority(title: string): SeniorityLevel | null {
  const t = title.toLowerCase();
  for (const [level, pattern] of SENIORITY_PATTERNS) {
    if (pattern.test(t)) return level;
  }
  return null;
}

// ---------------------------------------------------------------- dealbreakers

const DEALBREAKER_PATTERNS: Record<Dealbreaker, RegExp> = {
  travel: /\b(travel\s+(?:up\s+to\s+)?\d{1,3}\s*%|willing(?:ness)?\s+to\s+travel|frequent\s+travel|travel\s+required)\b/i,
  on_call: /\b(on[-\s]?call|pager\s+duty|24\/7\s+rotation)\b/i,
  onsite_required: /\b(on[-\s]?site\s+(?:only|required)|in[-\s]?office\s+(?:\d+\s+days|required)|must\s+(?:be|work)\s+(?:on[-\s]?site|in\s+office)|no\s+remote)\b/i,
  // Shared with the posting reader (sponsorship.ts), so the deal breaker
  // fires on exactly the postings tagged as not offering sponsorship.
  no_sponsorship: NO_SPONSORSHIP_RE,
  contract_only: /\b(contract(?:or)?\s+(?:position|role|only)|1099|fixed[-\s]term|temporary\s+(?:position|contract))\b/i,
  security_clearance: /\b(security\s+clearance|ts\/sci|top\s+secret|secret\s+clearance|public\s+trust)\b/i,
  // "unpaid" was previously an unqualified alternative, which fired on any
  // posting containing the word anywhere — "no unpaid homework, ever" (a
  // hiring-process perk), "follow up with unpaid claims" (a medical-billing
  // duty), "Sabbatical … (unpaid)" (a benefit). Since this flag HIDES a job
  // when the user selects the deal-breaker, a false positive silently drops a
  // good role, which is the costlier error. Every alternative now carries its
  // own qualifier, so the word only counts when it modifies the role itself.
  // The qualifier can lead ("unpaid position") or trail ("year long
  // commitment, unpaid"), so both orders are matched.
  unpaid_equity_only:
    /\b(equity[-\s]only|unpaid\s+(?:position|role|internship|opportunity|commitment)|(?:position|role|internship|commitment)\s*,?\s*(?:is\s+)?unpaid|no\s+salary|deferred\s+compensation)\b/i,
};

/** Deal-breakers the job text triggers AND the user actually cares about. */
export function detectDealbreakers(
  job: ScorableJob,
  profile: MatchProfile['profile'],
): Dealbreaker[] {
  if (profile.dealbreakers.length === 0) return [];

  // Prefer the flags computed at ingestion. Re-running seven regexes over a
  // ~5KB description for every job in a scoring batch is pure repeated work,
  // and reading the stored column also guarantees the score agrees with what
  // search and the detail pane show. Falls back to matching in-process for
  // rows not yet backfilled, and for jobs being scored before insert.
  const stored = job.dealbreaker_flags;
  if (stored) {
    const flagged = new Set<string>(stored as readonly string[]);
    return profile.dealbreakers.filter(
      (db) => flagged.has(db) || (db === 'onsite_required' && job.remote_mode === 'onsite'),
    );
  }

  const haystack = `${job.title} ${job.description ?? ''} ${job.location ?? ''}`;
  const hits: Dealbreaker[] = [];

  for (const db of profile.dealbreakers) {
    if (db === 'onsite_required' && job.remote_mode === 'onsite') {
      hits.push(db);
      continue;
    }
    if (DEALBREAKER_PATTERNS[db].test(haystack)) hits.push(db);
  }
  return hits;
}

/**
 * How the posting's stated experience bar compares to the candidate's.
 *
 * Returns the neutral 0.5 whenever either side is unknown — most postings state
 * no bar, and a missing number must never look like a bad one.
 *
 * Being UNDER the bar is penalised far more steeply than being over it. A
 * couple of years short is routinely fine and worth surfacing; ten years short
 * is not. Over the bar tapers only gently: being more experienced than asked is
 * a mild signal that the role may be junior, never a reason to bury it.
 */
/**
 * A years ask scoped to a field, from the posting's own read.
 *
 * jsonb, so narrowed structurally rather than trusted. Only an ask that names
 * both a number and an area is useful here; the card handles the rest.
 */
function scopedAskFrom(requirements: unknown): { years: number; area: string } | null {
  if (!Array.isArray(requirements)) return null;
  for (const entry of requirements) {
    if (!entry || typeof entry !== 'object') continue;
    const { kind, years, area } = entry as Record<string, unknown>;
    if (kind === 'credential' && typeof years === 'number' && typeof area === 'string') {
      return { years, area };
    }
  }
  return null;
}

/**
 * Experience fit, scoped to the field the posting is actually asking about.
 *
 * "5+ years" on a Supply Chain Specialist posting means five years of supply
 * chain, not five years of anything. The unscoped comparison handed a 0.98 to
 * a résumé with 2 of the asked 5 years in the field, because its career total
 * was 6 — measured live, 11.5 of that job's 89 points. The card learned to
 * scope in the years-of-experience fix; this brings the scorer to the same
 * answer, through the same `yearsToward`, so the two cannot diverge again.
 *
 * The field comes from the posting's LLM read when the job has one, else from
 * the title when it names exactly one area (`areaFromTitle`), else the ask
 * stays unscoped. Every fallback lands on the old behaviour — career years —
 * so a job we cannot scope scores exactly as before, never worse.
 *
 * Years from an ADJACENT area are dampened toward neutral rather than taken
 * at face value: accounting years count toward a finance ask, but as weaker
 * evidence, in either direction.
 */
export function scopedExperienceFit(
  job: Pick<ScorableJob, 'title' | 'years_experience_min' | 'requirements'>,
  resume: { years_experience: number | null; experience_areas?: { area: string; years: number }[] } | null,
): number {
  const scoped = scopedAskFrom(job.requirements);
  const required = scoped ? scoped.years : (job.years_experience_min ?? null);
  const area = scoped ? scoped.area : areaFromTitle(job.title);

  const toward = yearsToward(resume?.experience_areas, resume?.years_experience ?? null, area);
  if (toward === null) {
    // The résumé carries no per-area split — the old comparison is the best
    // one available, and a missing split must never read worse than before.
    return experienceFit(required, resume?.years_experience);
  }

  const fit = experienceFit(required, toward.years);
  return toward.exact ? fit : 0.5 + (fit - 0.5) * 0.7;
}

export function experienceFit(
  required: number | null | undefined,
  candidate: number | null | undefined,
): number {
  if (required == null || candidate == null) return 0.5;
  if (required <= 0) return 0.5;

  if (candidate >= required) {
    const excess = candidate / required - 1;
    return clamp01(Math.max(0.7, 1 - excess * 0.1));
  }

  const gap = required - candidate;
  if (gap <= 1) return 0.8;
  if (gap <= 2) return 0.65;
  return clamp01(Math.max(0.1, (candidate / required) * 0.6));
}

/**
 * Whether the candidate clears the degree a posting requires.
 *
 * Asymmetric on purpose, and deliberately forgiving:
 *
 *  - A posting stating no requirement is a mild positive (0.6), not a neutral
 *    unknown — "no degree needed" really is one less barrier.
 *  - An unknown candidate education returns the neutral 0.5. Most résumés we
 *    parse heuristically won't yield a degree, and absence of evidence must not
 *    read as absence of the degree.
 *  - Falling short of a stated degree is softened when the posting says "or
 *    equivalent experience", because there the degree is not really a gate.
 *
 * Exceeding the requirement is NOT penalised. Unlike experience, where being
 * far over the bar hints the role is junior, holding a higher degree than asked
 * says nothing bad about the fit.
 */
export function educationFit(
  required: EducationLevel | null | undefined,
  equivalentOk: boolean | undefined,
  candidate: EducationLevel | null | undefined,
): number {
  if (!required) return 0.6;
  if (!candidate) return 0.5;

  const gap = EDUCATION_RANK[required] - EDUCATION_RANK[candidate];
  if (gap <= 0) return 1;
  // The posting itself says experience can stand in, so a shortfall is soft.
  if (equivalentOk) return 0.7;
  return gap === 1 ? 0.45 : 0.2;
}

/**
 * Every deal-breaker a posting trips, independent of any user's profile.
 *
 * `detectDealbreakers` above answers "which of THIS user's deal-breakers does
 * this job hit", which is the right question when scoring one job for one
 * person. This answers the profile-free version, so the flags can be stored on
 * the job itself (`jobs.dealbreaker_flags`) and counted in SQL — onboarding
 * needs "how many of your matches would this rule out?" across the whole table,
 * which per-row JS cannot serve.
 *
 * Shares DEALBREAKER_PATTERNS with `detectDealbreakers` deliberately: the
 * stored flags must agree with what the scorer computes, so there is exactly
 * one definition of what "on-call" looks like in a posting.
 */
export function dealbreakerFlags(
  job: Pick<ScorableJob, 'title' | 'description' | 'location' | 'remote_mode'>,
): Dealbreaker[] {
  const haystack = `${job.title} ${job.description ?? ''} ${job.location ?? ''}`;
  const hits: Dealbreaker[] = [];

  for (const db of DEALBREAKERS) {
    if (db === 'onsite_required' && job.remote_mode === 'onsite') {
      hits.push(db);
      continue;
    }
    if (DEALBREAKER_PATTERNS[db].test(haystack)) hits.push(db);
  }
  return hits;
}

// ---------------------------------------------------------------- requirements

const REQUIREMENT_KIND_SET = new Set(['credential', 'domain', 'tool']);
const AREA_SET = new Set<string>(EXPERIENCE_AREAS);

/**
 * The posting's extracted requirements, narrowed from jsonb.
 *
 * The column is written by `readPosting` and its shape is trusted there, but
 * here it arrives as `unknown`, so each entry is checked rather than cast. An
 * entry that does not fit is dropped rather than failing the whole job.
 */
export function postingRequirementsFrom(requirements: unknown): PostingRequirement[] {
  if (!Array.isArray(requirements)) return [];
  const out: PostingRequirement[] = [];
  for (const entry of requirements) {
    if (!entry || typeof entry !== 'object') continue;
    const { label, kind, area, years } = entry as Record<string, unknown>;
    if (typeof label !== 'string' || typeof kind !== 'string' || !REQUIREMENT_KIND_SET.has(kind)) {
      continue;
    }
    out.push({
      label,
      kind: kind as PostingRequirement['kind'],
      area: typeof area === 'string' && AREA_SET.has(area) ? (area as ExperienceArea) : null,
      years: typeof years === 'number' && Number.isFinite(years) ? years : null,
    });
  }
  return out;
}

/**
 * The qualification rows this job's checklist shows for this candidate.
 *
 * The same rows the decision card renders, built from the same shared module,
 * so the score can never again say "strong" beside "4 of 10 met".
 */
export function jobQualificationRows(
  job: Pick<
    ScorableJob,
    'title' | 'years_experience_min' | 'education_level' | 'education_equivalent_ok' | 'requirements' | 'user_verdicts'
  >,
  { resume, resumeText }: Pick<MatchProfile, 'resume' | 'resumeText'>,
): RequirementRow[] {
  return qualificationRows(
    {
      yearsExperienceMin: job.years_experience_min ?? null,
      educationLevel: job.education_level ?? null,
      educationEquivalentOk: job.education_equivalent_ok ?? false,
      jobTitle: job.title,
    },
    {
      yearsExperience: resume?.years_experience ?? null,
      educationLevel: resume?.education_level ?? null,
      experienceAreas: resume?.experience_areas,
      resumeText,
    },
    postingRequirementsFrom(job.requirements),
    job.user_verdicts ?? [],
  );
}

// ---------------------------------------------------------------- title

/**
 * Words that say what LEVEL a title is, not what the work is. Left out when
 * measuring how much of a job title the candidate's targets account for, so
 * "Senior Program Manager" isn't marked down for the word "Senior" (seniority
 * has its own feature).
 */
const TITLE_LEVEL_WORDS = new Set([
  'senior', 'sr', 'sr.', 'junior', 'jr', 'jr.', 'staff', 'principal', 'lead', 'head',
  'associate', 'assistant', 'entry', 'level', 'mid', 'ii', 'iii', 'iv', 'i',
  'remote', 'hybrid', 'contract', 'temporary', 'part', 'time', 'full',
]);

/**
 * How well a job title matches what the candidate is looking for, 0-1.
 *
 * Two directions, multiplied. RECALL: how much of the best target title
 * appears in the job title (what this used to be on its own). PRECISION: how
 * much of the job title's own work words are accounted for by ANY of the
 * candidate's targets or past titles.
 *
 * Recall alone gave "Legal Consultant - Intellectual Property" a perfect 1.0
 * for someone targeting "Consultant": every word of the target was there, and
 * the three words saying it's a legal IP role counted for nothing. With
 * precision, that title is one quarter accounted for and scores 0.62, while
 * "Program Manager, Energy" for a program manager stays at 0.83.
 *
 * Precision only softens: it is weighted at half, so a strong recall is never
 * pushed below 0.5 by an unfamiliar word or two.
 */
export function titleFit(
  jobTitle: string,
  targetTitles: readonly string[],
  resumeTitles: readonly string[],
): number {
  const titleTokens = tokenSet(jobTitle);
  const targetScores = targetTitles.map((t) => coverage(tokenSet(t), titleTokens));
  const resumeScores = resumeTitles.map((t) => coverage(tokenSet(t), titleTokens) * 0.7);
  const all = [...targetScores, ...resumeScores];
  if (all.length === 0) return 0.4;
  const recall = Math.max(...all);

  const workWords = new Set([...titleTokens].filter((t) => !TITLE_LEVEL_WORDS.has(t) && !/^\d+$/.test(t)));
  if (workWords.size === 0) return recall;
  const known = new Set([...targetTitles, ...resumeTitles].flatMap((t) => tokenize(t)));
  let covered = 0;
  for (const w of workWords) if (known.has(w)) covered++;
  const precision = covered / workWords.size;

  const fit = clamp01(recall * (0.5 + 0.5 * precision));
  return fit * departmentFactor(jobTitle, [...targetTitles, ...resumeTitles]);
}

/**
 * Departments a title can put in front of a role: "People Operations
 * Coordinator" is an HR job, not an operations job, for someone who has never
 * worked in HR. Each group is one department; its words are synonyms, so a
 * candidate whose titles say "HR" isn't marked down for "People".
 *
 * Deliberately short. Words like data, engineering, customer, client, product
 * and design name who a job serves more often than what it is, and including
 * them hurt real matches when this was measured on live accounts (2026-11-13:
 * "Customer Success Manager (Pharmacy)" fell from rank 13 to 153 for a
 * customer success candidate under a long list). Clinical words (clinical,
 * medical, nursing) are left out for the same reason: in "Licensed Clinical
 * Social Worker" they name the specialty of a social worker's own field.
 */
export const DEPARTMENT_GROUPS: Readonly<Record<string, readonly string[]>> = {
  people: ['people', 'hr', 'human', 'personnel', 'payroll', 'benefits', 'compensation'],
  talent: ['talent', 'recruiting', 'recruiter', 'recruitment'],
  marketing: ['marketing'],
  sales: ['sales'],
  media: ['media'],
  legal: ['legal', 'paralegal'],
  finance: ['finance', 'financial', 'accounting', 'payable', 'receivable', 'tax', 'treasury', 'audit'],
  event: ['event', 'events', 'conference'],
  retail: ['retail'],
};

/** Title fit is multiplied by this for each department the candidate doesn't know. */
export const UNKNOWN_DEPARTMENT_FACTOR = 0.6;

const DEPARTMENT_OF = new Map<string, string>(
  Object.entries(DEPARTMENT_GROUPS).flatMap(([group, words]) => words.map((w) => [w, group] as const)),
);

function departmentsIn(tokens: Iterable<string>): Set<string> {
  const groups = new Set<string>();
  for (const t of tokens) {
    const group = DEPARTMENT_OF.get(t);
    if (group) groups.add(group);
  }
  return groups;
}

/**
 * The part of a title that says what the job is: the text before the first
 * comma, " - ", "(" or ":". "Program Manager, People Operations" is a program
 * manager job that happens to sit in People; only "Program Manager" is read.
 * A bracket at the very start ("(Junior) Sales Operations Manager") is skipped
 * so the head isn't empty.
 */
export function titleHead(title: string): string {
  const rest = title.replace(/^\s*\([^)]*\)\s*/, '');
  return rest.split(/,| - | – |\(|:/)[0] ?? rest;
}

/**
 * How much a department named at the head of a job title costs it, for a
 * candidate whose own titles (targets and résumé) never name that department.
 * 1 when nothing applies. Three guards keep it narrow:
 * - a department counts as known if any of its words is in the candidate's
 *   titles;
 * - only the head of the job title is read (see titleHead);
 * - no penalty at all when the job title also names a department the
 *   candidate knows, so "Event Marketing Specialist" is fine for a marketer.
 */
export function departmentFactor(jobTitle: string, candidateTitles: readonly string[]): number {
  if (candidateTitles.length === 0) return 1;
  const known = departmentsIn(candidateTitles.flatMap((t) => tokenize(t)));
  const inTitle = departmentsIn(tokenize(jobTitle));
  for (const group of inTitle) if (known.has(group)) return 1;
  let unknown = 0;
  for (const group of departmentsIn(tokenize(titleHead(jobTitle)))) if (!known.has(group)) unknown++;
  return UNKNOWN_DEPARTMENT_FACTOR ** unknown;
}

// ---------------------------------------------------------------- location

/**
 * The country the candidate is searching in: the first of their stated
 * locations that names one, else the location on their résumé. Null when
 * neither says, and then no remote job is marked down for its country.
 */
export function candidateCountry(
  locations: readonly string[],
  resumeLocation: string | null | undefined,
): string | null {
  for (const l of locations) {
    const c = parseCountry(l);
    if (c) return c;
  }
  return parseCountry(resumeLocation ?? null);
}

/**
 * Whether the job is in a different country from the one the candidate is
 * searching in. False whenever either side can't be told, so an unclear
 * location is never treated as foreign.
 */
export function jobIsAbroad(
  job: Pick<ScorableJob, 'location'>,
  { profile, resume }: Pick<MatchProfile, 'profile' | 'resume'>,
): boolean {
  const userCountry = candidateCountry(profile.locations, resume?.location);
  const jobCountry = parseCountry(job.location);
  return userCountry !== null && jobCountry !== null && jobCountry !== userCountry;
}

// ---------------------------------------------------------------- features

/** Tool/domain requirement labels from a read posting, for skill matching. */
function skillRequirementLabels(requirements: unknown): string[] | null {
  if (!Array.isArray(requirements)) return null;
  const labels: string[] = [];
  for (const entry of requirements) {
    if (!entry || typeof entry !== 'object') continue;
    const { kind, label } = entry as Record<string, unknown>;
    if ((kind === 'tool' || kind === 'domain') && typeof label === 'string') labels.push(label);
  }
  return labels.length > 0 ? labels : null;
}

export function extractFeatures(
  job: ScorableJob,
  { profile, resume, resumeText }: MatchProfile,
): FeatureVector {
  const titleTokens = tokenSet(job.title);
  const descTokens = tokenSet((job.description ?? '').slice(0, 6000));
  const companyTokens = tokenSet(job.company);

  // --- title_match: how much of the target is in the title, softened by how
  // much of the title the candidate's targets account for (see titleFit).
  const title_match = titleFit(job.title, profile.target_titles, resume?.titles ?? []);

  // --- seniority_match: rank distance to the nearest desired level
  const jobSeniority = inferJobSeniority(job.title);
  let seniority_match = 0.5;
  if (jobSeniority && profile.seniority.length > 0) {
    const jobRank = SENIORITY_RANK[jobSeniority];
    const best = Math.min(
      ...profile.seniority.map((s) => Math.abs(SENIORITY_RANK[s] - jobRank)),
    );
    seniority_match = clamp01(1 - best / 3);
  } else if (jobSeniority && resume?.seniority) {
    const distance = Math.abs(
      SENIORITY_RANK[resume.seniority] - SENIORITY_RANK[jobSeniority],
    );
    seniority_match = clamp01(1 - distance / 3);
  }

  // --- industry_match
  const industries = [...profile.industries, ...(resume?.industries ?? [])];
  let industry_match = 0.45;
  if (industries.length > 0) {
    const haystack = new Set([...companyTokens, ...descTokens, ...titleTokens]);
    const best = Math.max(
      ...industries.map((i) => coverage(tokenSet(i), haystack)),
    );
    industry_match = clamp01(0.35 + best * 0.65);
  }

  // Whether the job is in one of the user's places, read as city, state and
  // metro (src/lib/location/place.ts). The feed filters on the same answer.
  const abroad = jobIsAbroad(job, { profile, resume });
  const place = placeFit({
    location: job.location,
    remoteMode: job.remote_mode,
    wanted: profile.locations,
    remoteModes: profile.remote_modes,
    abroad,
  });

  // --- remote_match. Hybrid or onsite is only the mode they asked for when
  // the office is somewhere they'd go: hybrid in Boston is no fit for someone
  // who chose San Francisco.
  let remote_match = 0.5;
  if (job.remote_mode && profile.remote_modes.length > 0) {
    remote_match = profile.remote_modes.includes(job.remote_mode) ? 1 : 0.05;
    if (remote_match === 1 && job.remote_mode !== 'remote' && place === 'outside') remote_match = 0.25;
  } else if (profile.remote_modes.length > 0 && !job.remote_mode) {
    remote_match = 0.5;
  }

  // --- location_match (a remote job the user accepts is location-satisfied —
  // but only in the country they're searching in. "Remote - United Kingdom"
  // and "APAC - Singapore - Remote" used to score a perfect location match for
  // someone in San Francisco; remote work across a border usually still needs
  // the right to work there.)
  let location_match = 0.5;
  if (abroad) {
    location_match = 0.1;
  } else if (job.remote_mode === 'remote' && profile.remote_modes.includes('remote')) {
    location_match = 1;
  } else if (place === 'match') {
    location_match = 1;
  } else if (place === 'outside') {
    location_match = 0;
  }

  // --- salary_match
  let salary_match = 0.5;
  if (profile.min_salary == null) {
    salary_match = 0.6;
  } else {
    const offered = job.salary_max ?? job.salary_min;
    if (offered != null && offered > 0) {
      const ratio = offered / profile.min_salary;
      // 1.0 at exactly the floor, gentle bonus above, steep falloff below.
      salary_match = ratio >= 1 ? clamp01(0.85 + (ratio - 1) * 0.3) : clamp01(ratio * 0.7);
    }
  }

  // --- company_size_match
  // Jobs carry no company-size field, so this is inferred from the source:
  // ATS boards skew startup/growth, USAJobs is government/enterprise.
  let company_size_match = 0.5;
  if (profile.company_sizes.length > 0) {
    const startupish = profile.company_sizes.some((s) =>
      ['seed', 'early', 'growth'].includes(s),
    );
    const largeish = profile.company_sizes.some((s) =>
      ['midmarket', 'large', 'enterprise'].includes(s),
    );
    const isAts = ['greenhouse', 'lever', 'ashby'].includes(job.source_type);
    if (job.source_type === 'usajobs') company_size_match = largeish ? 0.85 : 0.2;
    else if (isAts) company_size_match = startupish ? 0.7 : 0.45;
  }

  // --- skills_match
  // Of the skills THIS posting names, the share the résumé evidences — read
  // from its extracted requirements when present, else from its description via
  // the vocabulary, and searched against the full résumé text rather than the
  // 15-skill parse. Directional on purpose: measuring the posting's asks, not
  // résumé breadth, is what stops a skill-stuffed résumé matching everything.
  const requirementLabels = skillRequirementLabels(job.requirements);
  const named = namedSkills(job.description, requirementLabels);
  const skills_match = skillsCoverageScore(named, resumeText);

  // --- recency: half-life of about two weeks
  let recency = 0.5;
  if (job.posted_at) {
    const ageDays = (Date.now() - new Date(job.posted_at).getTime()) / 86_400_000;
    recency = ageDays < 0 ? 1 : clamp01(Math.exp(-ageDays / 20));
  }

  // --- experience_match
  const experience_match = scopedExperienceFit(job, resume);

  // --- education_match
  // The highest FINISHED degree, when the résumé text shows its degrees: the
  // parsed level can count one still in progress, which the checklist doesn't.
  const resumeDegrees = degreesFrom(resumeText);
  const education_match = educationFit(
    job.education_level,
    job.education_equivalent_ok,
    resumeDegrees.length > 0
      ? (highestCompletedLevel(resumeDegrees) as EducationLevel | null)
      : resume?.education_level,
  );

  // --- requirements_match: share of the posting's qualifications covered.
  // Neutral when there is nothing to check (posting not read yet, or it
  // states no qualifications) — an unread posting must not look like a miss.
  const requirements_match =
    requirementsFit(jobQualificationRows(job, { resume, resumeText })) ?? 0.5;

  return {
    title_match,
    seniority_match,
    experience_match,
    education_match,
    industry_match,
    location_match,
    remote_match,
    salary_match,
    company_size_match,
    skills_match,
    requirements_match,
    recency,
  };
}

/**
 * Namespaced tokens the learning layer keeps per-token affinities for.
 * Namespacing prevents a company called "Staff" colliding with the title token.
 */
/**
 * The title tokens (`title:<word>`) for the words in these target titles: the
 * words the user said they want. Learning never holds these against them
 * (learning.ts, and tokenBonusFor in heuristic.ts).
 */
export function wantedTitleWords(targetTitles: readonly string[]): Set<string> {
  return new Set(targetTitles.flatMap((t) => tokenize(t)).map((w) => `title:${w}`));
}

export function learningTokens(job: ScorableJob): string[] {
  const tokens = new Set<string>();
  for (const t of tokenize(job.title).slice(0, 8)) tokens.add(`title:${t}`);
  tokens.add(`company:${job.company.toLowerCase().trim()}`);
  tokens.add(`source:${job.source_type}`);
  if (job.remote_mode) tokens.add(`remote:${job.remote_mode}`);
  const seniority = inferJobSeniority(job.title);
  if (seniority) tokens.add(`seniority:${seniority}`);
  return [...tokens];
}
