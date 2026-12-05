/**
 * Shared domain types — the single source of truth for the whole app.
 *
 * These mirror the database enums in supabase/migrations/*_core_schema.sql.
 * Nothing in the codebase should redeclare these shapes; import from here.
 */

// ---------------------------------------------------------------- enums

/**
 * Runnable feed types: each has an adapter in the registry and can be
 * configured as a row in `job_sources`.
 */
export const JOB_SOURCE_TYPES = [
  'remotive',
  'remoteok',
  'greenhouse',
  'lever',
  'ashby',
  'adzuna',
  'usajobs',
  'linkedin_email',
  'workday',
] as const;
export type JobSourceType = (typeof JOB_SOURCE_TYPES)[number];

/**
 * Where a job came from: any feed, or 'extension' for a job the user saved
 * from a page with the browser extension. There is no 'extension' feed — the
 * Postgres enum carries the value for jobs.source_type, and a check
 * constraint keeps it out of job_sources.type.
 */
export const JOB_ORIGINS = [...JOB_SOURCE_TYPES, 'extension'] as const;
export type JobOrigin = (typeof JOB_ORIGINS)[number];

/**
 * The origin of a job someone captured with the extension. Its content came
 * from that user's browser, so it is private to them: it reaches a feed only
 * through their own job_matches row, and anything that reads the shared index
 * (scoring sweeps, onboarding counts and preview) must skip it. A feed that
 * later ingests the same job replaces the capture (`ingest_jobs`), after which
 * it is an ordinary listing.
 */
/** The application profile autofill uses (src/lib/application-profile.ts). */
export type { ApplicationProfileData as ApplicationProfile } from './ext/protocol';

export const CAPTURED_ORIGIN = 'extension' satisfies JobOrigin;

export function isJobSourceType(value: string): value is JobSourceType {
  return (JOB_SOURCE_TYPES as readonly string[]).includes(value);
}

import type { EducationLevel } from './education';

export const SALARY_PERIODS = ['year', 'month', 'week', 'day', 'hour'] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

export const REMOTE_MODES = ['remote', 'hybrid', 'onsite'] as const;
export type RemoteMode = (typeof REMOTE_MODES)[number];

export const REMOTE_MODE_LABELS: Record<RemoteMode, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'Onsite',
};

export const SENIORITY_LEVELS = [
  'intern',
  'junior',
  'mid',
  'senior',
  'staff',
  'principal',
  'director',
  'vp',
  'exec',
] as const;
export type SeniorityLevel = (typeof SENIORITY_LEVELS)[number];

/** Display names for the levels above. Kept beside the vocabulary so the
 *  onboarding wizard and the settings editor can't drift apart on wording. */
export const SENIORITY_LABELS: Record<SeniorityLevel, string> = {
  intern: 'Intern',
  junior: 'Entry',
  mid: 'Mid',
  senior: 'Senior',
  staff: 'Staff',
  principal: 'Principal',
  director: 'Director',
  vp: 'VP',
  exec: 'Executive',
};

/** Ordinal position of each seniority level, used for distance-based scoring. */
export const SENIORITY_RANK: Record<SeniorityLevel, number> = {
  intern: 0,
  junior: 1,
  mid: 2,
  senior: 3,
  staff: 4,
  principal: 5,
  director: 6,
  vp: 7,
  exec: 8,
};

export const COMPANY_SIZES = [
  'seed',
  'early',
  'growth',
  'midmarket',
  'large',
  'enterprise',
] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];

export const COMPANY_SIZE_LABELS: Record<CompanySize, string> = {
  seed: 'Seed',
  early: 'Early stage',
  growth: 'Growth',
  midmarket: 'Mid-market',
  large: 'Large',
  enterprise: 'Enterprise',
};

export const DEALBREAKERS = [
  'travel',
  'on_call',
  'onsite_required',
  'no_sponsorship',
  'contract_only',
  'security_clearance',
  'unpaid_equity_only',
] as const;
export type Dealbreaker = (typeof DEALBREAKERS)[number];

export const DEALBREAKER_LABELS: Record<Dealbreaker, string> = {
  travel: 'Travel required',
  on_call: 'On-call',
  onsite_required: 'Onsite required',
  no_sponsorship: 'No visa sponsorship',
  contract_only: 'Contract only',
  security_clearance: 'Security clearance',
  unpaid_equity_only: 'Unpaid / equity-only',
};

/**
 * The decisions that teach the learning layer. The log also holds `clear`
 * (a save or apply taken back, see `clearDecision` in app/feed/actions.ts),
 * which job_feed reads as undecided and which teaches nothing, so it isn't
 * one of these.
 */
export const DECISION_ACTIONS = ['save', 'applied', 'deny'] as const;
export type DecisionAction = (typeof DECISION_ACTIONS)[number];

/**
 * Why a job was denied, when the user says. Stored in `decisions.reason_tags`
 * and used by the learning layer to learn from the part of the job the reason
 * names (src/lib/matching/learning.ts), instead of from everything about it.
 * `too_junior`, `too_senior`, `comp_too_low`, `wrong_location` and
 * `not_my_industry` are the keys the old reason form wrote, kept so earlier
 * decisions still read the same.
 */
export const DENY_REASONS = [
  'wrong_field',
  'not_my_industry',
  'wrong_company',
  'too_senior',
  'too_junior',
  'comp_too_low',
  'wrong_location',
] as const;
export type DenyReason = (typeof DENY_REASONS)[number];

export function isDenyReason(value: string): value is DenyReason {
  return (DENY_REASONS as readonly string[]).includes(value);
}

export type ScoreSource = 'llm' | 'heuristic' | 'learned';

/** Derived feed status (see the `job_feed` view). */
export type FeedStatus = 'pending' | 'save' | 'applied' | 'deny';

/**
 * A posting the user left Weavio to apply to and hasn't confirmed yet. Lives in
 * their browser only (see `lib/apply-check.ts`); nothing is recorded until they
 * answer "Did you apply?".
 */
export interface PendingApply {
  jobId: string;
  title: string;
  company: string;
  /** Epoch milliseconds when they clicked Apply. */
  openedAt: number;
}

/**
 * One job offered in a Studio tool's job picker: a saved job in the résumé
 * tailor, an application at the interview stage in the coach.
 */
export interface StudioPickerJob {
  jobId: string;
  title: string;
  company: string;
  /** The tracker application, for the coach; null in the résumé tailor. */
  applicationId: string | null;
}

/**
 * Application-tracker pipeline stage. Order is meaningful — it mirrors the
 * Postgres enum's declaration order, which the advance-only auto-seed relies on
 * (see docs/STRUCTURE-BUILD-SPEC.md §8).
 */
export const APPLICATION_STAGES = ['saved', 'applied', 'interview', 'offer', 'closed'] as const;
export type ApplicationStage = (typeof APPLICATION_STAGES)[number];

/** A networking contact (Network section). */
export interface Contact {
  id: string;
  name: string;
  company: string | null;
  role: string | null;
  email: string | null;
  linkedin: string | null;
  status: string | null;
  goal: string | null;
  follow_up_date: string | null;
  notes: string | null;
}


/** A logged touchpoint with a contact (Network interactions log). */
export interface ContactInteraction {
  id: string;
  contact_id: string;
  kind: string | null;
  occurred_on: string;
  note: string | null;
}

// ---------------------------------------------------------------- profile

/** Structured onboarding answers. Never free text — scoring consumes these directly. */
export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  target_titles: string[];
  seniority: SeniorityLevel[];
  industries: string[];
  locations: string[];
  remote_modes: RemoteMode[];
  min_salary: number | null;
  salary_currency: string;
  company_sizes: CompanySize[];
  dealbreakers: Dealbreaker[];
  onboarding_completed_at: string | null;
  /** Résumé corrections from Settings. Raw jsonb — narrow with `readOverrides`. */
  resume_overrides?: unknown;
}

/** Structured signal extracted from an uploaded resume. */
/** Years spent in one kind of work, from the résumé's dated roles. */
export interface ExperienceArea {
  area: string;
  years: number;
}

export interface ResumeSignal {
  skills: string[];
  /** Whole career length. See `experience_areas` for how it splits. */
  years_experience: number | null;
  /**
   * The career broken down by kind of work.
   *
   * Six years at one employer, three in customer service and three in finance,
   * is six years total and three of finance. Without this the app answered a
   * posting asking for six years of finance with "met, your résumé shows 6".
   */
  experience_areas: ExperienceArea[];
  titles: string[];
  industries: string[];
  seniority: SeniorityLevel | null;
  /**
   * Highest degree the résumé claims. Note the asymmetry with a job posting's
   * `education_level`: a posting states what it REQUIRES (and may merely
   * prefer a higher degree), while a résumé states what the person HAS.
   */
  education_level: EducationLevel | null;
  /**
   * Where the candidate is based, as written on the résumé ("Denver, CO").
   * Onboarding pre-fills the "Where" answer from this and marks it with ✦ —
   * the flow's first rule is to never make the user type what we can read.
   */
  location: string | null;
  summary?: string;
}

export const EMPTY_RESUME_SIGNAL: ResumeSignal = {
  skills: [],
  years_experience: null,
  experience_areas: [],
  titles: [],
  industries: [],
  seniority: null,
  education_level: null,
  location: null,
};

/** Everything the matching engine knows about the user. */
export interface MatchProfile {
  profile: Profile;
  resume: ResumeSignal | null;
  /** The résumé's full lowercased text, for skill coverage — the parsed
   *  15-skill array is too small to score against. Optional; absent = no text. */
  resumeText?: string | null;
  /**
   * Id of the active résumé the text came from. Requirement verdicts are
   * stored against it, so a new upload makes old verdicts stale rather than
   * silently judging a résumé the user has since replaced.
   */
  resumeId?: string | null;
}

/**
 * An AI judgment of whether a résumé meets one of a posting's requirements
 * (`requirement_verdicts.verdicts`, one per requirement label).
 *
 * Replaces word matching for that requirement when present: word matching
 * can't tell that "Program Manager, 2019-2024" satisfies "program management
 * experience", and a person reading the résumé can.
 */
export interface RequirementVerdict {
  /** The requirement's label exactly as the posting read produced it. */
  label: string;
  status: 'met' | 'unmet' | 'unknown';
  /**
   * For `met`: a short quote from the résumé that shows it. Checked against
   * the résumé text before it is stored — a verdict whose quote isn't there
   * is downgraded to `unknown`, never trusted.
   */
  evidence: string | null;
}

// ---------------------------------------------------------------- jobs

/**
 * A listing as produced by an ingestion adapter (or captured by the browser
 * extension), before dedupe/persistence.
 */
export interface IngestedJob {
  source_type: JobOrigin;
  source_name: string;
  external_id: string | null;
  title: string;
  company: string;
  location: string | null;
  remote_mode: RemoteMode | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  /**
   * Period the posting stated pay in. salary_min/max are always annualized;
   * this says whether that was the posting's own figure or our x2080.
   */
  salary_period?: SalaryPeriod;
  description: string | null;
  url: string;
  posted_at: string | null; // ISO 8601
  raw?: unknown;
}

/** A persisted listing (global table — shared across all tenants). */
export interface Job extends IngestedJob {
  id: string;
  fingerprint: string;
  first_seen_at: string;
  /**
   * Deterministic facts read from the posting at ingestion (see
   * src/lib/ingestion/job-facts.ts). Optional here because a row written
   * before those columns existed, or a job being scored pre-insert, simply
   * won't carry them — every consumer treats absence as "not stated".
   */
  years_experience_min?: number | null;
  education_level?: EducationLevel | null;
  /** Posting accepts "or equivalent experience" in place of the degree. */
  education_equivalent_ok?: boolean;
  dealbreaker_flags?: Dealbreaker[];
  /**
   * The posting's asks as read by `readPosting` (jsonb in the DB, so untyped
   * here — narrow before use). Null until the job's feed page is first opened.
   */
  requirements?: unknown;
}

// ---------------------------------------------------------------- sources

/** Declarative config field, rendered by the Settings "add a source" UI. */
export interface SourceConfigField {
  key: string;
  label: string;
  placeholder?: string;
  help?: string;
  required: boolean;
  secret?: boolean;
}

export interface JobSource {
  id: string;
  user_id: string;
  name: string;
  type: JobSourceType;
  config: Record<string, string>;
  active: boolean;
  last_run_at: string | null;
  last_run_status: 'ok' | 'error' | null;
  last_run_message: string | null;
  last_run_job_count: number | null;
}

/**
 * The extension point for new job sources.
 *
 * To add a source that fits an existing shape (another Greenhouse company,
 * another API-key board), no code is needed — add a row to `job_sources` with
 * the service role (users can't write that table). To add a genuinely new
 * source TYPE:
 *   1. add the type to JOB_SOURCE_TYPES above and to the `job_source_type`
 *      Postgres enum via a migration (JOB_ORIGINS picks it up automatically)
 *   2. create src/lib/ingestion/adapters/<name>.ts exporting a JobSourceAdapter
 *   3. register it in src/lib/ingestion/registry.ts
 * Nothing else needs to change — the runner, normalizer, dedupe, scoring and
 * Settings UI are all driven off the registry.
 */
export interface JobSourceAdapter {
  type: JobSourceType;
  label: string;
  /** Short description shown in the Settings UI. */
  description: string;
  /** Whether this source works with no credentials. */
  keyless: boolean;
  /**
   * Whether one fetch returns every posting the board currently lists (a whole
   * ATS board in one response), as opposed to a capped or paged slice (Workday
   * returns the newest few hundred) or a feed with no notion of a board. Only
   * whole-board sources can close jobs by comparing listings: a job their
   * listing no longer includes is gone (docs/INGEST-PLAN.md). Everything else
   * closes on the 5-day time rule.
   */
  listsWholeBoard: boolean;
  configFields: SourceConfigField[];
  /** Fetch listings. Must throw on hard failure; the runner records the error. */
  fetchJobs(
    config: Record<string, string>,
    ctx: AdapterContext,
  ): Promise<IngestedJob[]>;
}

/**
 * An HTTP failure from a job board, with its status, so the runner can tell a
 * board that is gone (404) from one having a bad moment (5xx, 429). Adapters
 * throw it for a non-OK response; anything else stays a plain Error.
 */
export class FetchError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'FetchError';
  }
}

/**
 * The board answered, but not with a board (a malformed body where the listing
 * should be). Like a 403 it's a definite answer, not a bad moment: 14 days of
 * it in a row mean the board is gone (docs/INGEST-PLAN.md).
 */
export class UnreadableBoardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnreadableBoardError';
  }
}

export interface AdapterContext {
  /**
   * How many postings the runner will insert from this source. An adapter that
   * pays per posting (a request each, a paged API) fetches no more than this.
   * An adapter that gets the whole board in one response returns all of it:
   * the runner inserts the first `limit` and marks the rest seen, so a job
   * already in the index stays open for as long as its board lists it.
   */
  limit: number;
  /**
   * When this source last ran. Informational only: never use it to drop
   * postings. A whole-board source's jobs close when its listing no longer
   * includes them, and other jobs close when nobody has reported them for a
   * few days, so a source must report every posting it still lists, old or
   * new. Skipping older ones closed live jobs (found 2026-09-23).
   */
  since?: string;
  fetch: typeof fetch;
}

// ---------------------------------------------------------------- scoring

export const FEATURE_NAMES = [
  'title_match',
  'seniority_match',
  // How the posting's stated years-of-experience bar compares to the
  // candidate's. Distinct from seniority_match, which reads the job TITLE —
  // a "Senior Engineer" asking for 12 years and one asking for 4 are very
  // different jobs for the same person.
  'experience_match',
  // Whether the candidate clears the degree the posting REQUIRES. Only
  // meaningful now that résumé parsing reads education; before that there was
  // nothing to compare a stated requirement against.
  'education_match',
  'industry_match',
  'location_match',
  'remote_match',
  'salary_match',
  'company_size_match',
  'skills_match',
  // Share of the posting's stated qualifications the résumé covers — the same
  // rows the decision card's checklist shows (src/lib/matching/requirements.ts).
  // Neutral 0.5 when the posting has not been read or states none.
  'requirements_match',
  'recency',
] as const;
export type FeatureName = (typeof FEATURE_NAMES)[number];

/** Every feature is normalized to [0, 1]. */
export type FeatureVector = Record<FeatureName, number>;

/** Per-feature weights, learned over time. Non-negative. */
export type FeatureWeights = Record<FeatureName, number>;

/**
 * Learned per-token affinities, e.g. { 'title:staff': 0.4, 'company:stripe': -0.2 }.
 * Namespaced by facet so tokens from different facets never collide.
 */
export type TokenAffinities = Record<string, number>;

export interface ScoringState {
  weights: FeatureWeights;
  token_affinities: TokenAffinities;
  decision_count: number;
}

export interface ScoreExplanation {
  feature: FeatureName;
  value: number;
  weight: number;
  /** Share of the final score attributable to this feature, in points. */
  contribution: number;
  note: string;
}

export interface MatchResult {
  score: number; // 0-100
  reasoning: string;
  scored_by: ScoreSource;
  model?: string;
  signals: {
    features: FeatureVector;
    explanations: ScoreExplanation[];
    dealbreakers_hit: Dealbreaker[];
    /** Weight given to the learned score when blending with the cold-start score. */
    learned_blend: number;
    heuristic_score: number;
    llm_score?: number;
    /**
     * Fingerprint of the profile and résumé `llm_score` was made from
     * (coldStartKey). A rescore reuses `llm_score` only while it still matches.
     */
    llm_key?: string;
    /**
     * Highest score the requirements checklist allows (100 = no cap). Present
     * once the posting has been read; see requirementsCeiling.
     */
    requirements_ceiling?: number;
    /** Set when the job is in another country from the candidate's. See ABROAD_CEILING. */
    location_ceiling?: number;
  };
}

// ---------------------------------------------------------------- feed

/**
 * How a job's location stands against the places a user chose
 * (src/lib/location/place.ts): one of theirs, somewhere else, not stated
 * clearly enough to tell, or no places chosen.
 */
export type PlaceFit = 'match' | 'outside' | 'unclear' | 'any';

export interface FeedItem {
  job_id: string;
  title: string;
  company: string;
  location: string | null;
  remote_mode: RemoteMode | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: SalaryPeriod;
  description: string | null;
  url: string;
  source_type: JobOrigin;
  source_name: string | null;
  posted_at: string | null;
  first_seen_at: string;
  score: number;
  reasoning: string | null;
  signals: MatchResult['signals'];
  scored_by: ScoreSource;
  scored_at: string;
  status: FeedStatus;
  /** Set by the feed page from the user's places; absent where not computed. */
  place_fit?: PlaceFit;
  /** The employer's company record; null for the few jobs not linked to one. Absent where not loaded. */
  company_id?: string | null;
}

// ---------------------------------------------------------------- job field

/**
 * The line of work a job is in, read from its title (src/lib/jobs/field.ts)
 * for the feed's Field filter. A job whose title says nothing recognizable is
 * `other`, so every job has exactly one field.
 */
export const JOB_FIELDS = [
  'engineering',
  'data',
  'product',
  'design',
  'sales',
  'marketing',
  'support',
  'operations',
  'finance',
  'people',
  'legal',
  'healthcare',
  'education',
  'trades',
  'hospitality',
  'other',
] as const;
export type JobField = (typeof JOB_FIELDS)[number];

// ---------------------------------------------------------------- dream companies

/**
 * Companies a person really wants to work for (docs/DREAM-COMPANIES-PLAN.md).
 * The cap is also enforced by the database trigger `dream_companies_cap`;
 * change both together.
 */
export const DREAM_COMPANY_CAP = 10;

/**
 * A dream company's job moves to the top of Best match only at or above this
 * score, so a dream company can't fill the feed with roles in the wrong field.
 * The score itself is never changed.
 */
export const DREAM_FIT_FLOOR = 50;

/** One entry in a person's list: a tracked company, or a request for one Weavio doesn't track yet. */
export interface DreamCompany {
  id: string;
  /** Null while it's a request. */
  companyId: string | null;
  name: string;
  /** Set when this is a request for a company Weavio doesn't track yet. */
  requestedName: string | null;
  openJobs: number;
  /** Weavio fetches this company's own job board. */
  hasBoard: boolean;
  createdAt: string;
}

/** A company search result. */
export interface CompanyHit {
  id: string;
  name: string;
  openJobs: number;
  hasBoard: boolean;
}

// ---------------------------------------------------------------- interview coach

export const COACH_MODES = ['text', 'voice'] as const;
export type CoachMode = (typeof COACH_MODES)[number];

export const COACH_SESSION_KINDS = ['session', 'drill'] as const;
export type CoachSessionKind = (typeof COACH_SESSION_KINDS)[number];

export const COACH_SESSION_STATUSES = ['active', 'completed', 'abandoned'] as const;
export type CoachSessionStatus = (typeof COACH_SESSION_STATUSES)[number];

export const COACH_TURN_ROLES = ['interviewer', 'candidate'] as const;
export type CoachTurnRole = (typeof COACH_TURN_ROLES)[number];

export const COACH_TURN_KINDS = ['question', 'followup', 'answer', 'retry', 'pause'] as const;
export type CoachTurnKind = (typeof COACH_TURN_KINDS)[number];

/**
 * A practice session. `plan` and `feedback` are jsonb on the row; later steps
 * narrow them to CoachPlan (question planner) and SessionFeedback (scoring).
 */
export interface CoachSession {
  id: string;
  user_id: string;
  job_id: string | null;
  application_id: string | null;
  mode: CoachMode;
  kind: CoachSessionKind;
  status: CoachSessionStatus;
  plan: Record<string, unknown>;
  feedback: SessionFeedback | null;
  turn_count: number;
  started_at: string;
  completed_at: string | null;
  created_at: string;
}

/**
 * One turn in a session transcript. Append-only in the database: a turn is
 * classified before it is written, never patched afterward. `classification` is
 * jsonb on the row; the turn engine step narrows it to AnswerClassification.
 */
export interface CoachTurn {
  id: string;
  session_id: string;
  user_id: string;
  idx: number;
  role: CoachTurnRole;
  kind: CoachTurnKind;
  question_id: string | null;
  text: string;
  duration_ms: number | null;
  latency_ms: number | null;
  classification: AnswerClassification | null;
  created_at: string;
}

/** A saved story in the cross-job story bank. */
export interface CoachStory {
  id: string;
  user_id: string;
  title: string;
  body: string;
  competency: string | null;
  tags: string[];
  source_turn_id: string | null;
  created_at: string;
  updated_at: string;
}

export const COACH_QUESTION_SOURCES = ['gap', 'strength', 'classic'] as const;
export type CoachQuestionSource = (typeof COACH_QUESTION_SOURCES)[number];

export interface CoachQuestion {
  id: string;
  text: string;
  source: CoachQuestionSource;
  /** The requirement or feature label it probes; null for classics. */
  targets: string | null;
  competency: string | null;
  /** Whether the answer is expected to be a specific past incident. */
  expectStory: boolean;
}

export interface CoachPlan {
  questions: CoachQuestion[];
  briefSnapshot: {
    /** Null for general practice, a session with no job behind it. */
    jobTitle: string | null;
    company: string | null;
    gapLabels: string[];
    strengthLabels: string[];
  };
  generatedBy: 'llm' | 'template';
  createdAt: string;
}

export const ANSWER_CLASSES = [
  'story',
  'pseudo_story',
  'self_description',
  'off_topic',
  'no_answer',
] as const;
export type AnswerClass = (typeof ANSWER_CLASSES)[number];

export interface AnswerClassification {
  class: AnswerClass;
  hasAction: boolean;
  hasResult: boolean;
  wordCount: number;
  /** One short line on why it was classed this way, or 'unclassified' with no key. */
  specificityNote: string;
}

/** What the interviewer does after an answer. At most one follow-up per question. */
export type TurnDecision =
  | { kind: 'followup_incident' }
  | { kind: 'followup_result' }
  | { kind: 'followup_concise' }
  | { kind: 'advance' }
  | { kind: 'end' };

/** How the answer lined up with the question's target. */
export type AnswerAlignment = 'strong' | 'partial' | 'weak' | 'n/a';

export interface AnswerFeedback {
  questionId: string;
  class: AnswerClass;
  /** 0-100. Content only; delivery is never scored. */
  contentScore: number;
  /** Exactly two, concrete, quoting the answer. Two-positive by shape. */
  strengths: [string, string];
  /** Exactly one: the single highest-leverage change. */
  improvement: string;
  /** 90-150 words in the candidate's own words, or null when there is no
   *  material to build one from (or a fabricated one was dropped by the guard). */
  rewrite: string | null;
  /** Title of a saved story the rewrite was built from, when one fit the
   *  question's target. Null otherwise, and always null when the rewrite was
   *  dropped by the fact guard. */
  rewriteSource: string | null;
  retryRecommended: boolean;
  alignment: AnswerAlignment;
}

/** Descriptive delivery facts. Shown, never scored. */
export interface DeliveryStats {
  totalWords: number;
  meanWordsPerAnswer: number;
  longestAnswerWords: number;
  fillerCount: number;
  fillerPerHundred: number;
  /** Only when every answer turn carries a duration; null in text mode. */
  wordsPerMinute: number | null;
}

export interface SessionFeedback {
  answers: AnswerFeedback[];
  overall: string;
  /** Up to three question ids to retry first, lowest score first. */
  retryFirst: string[];
  delivery: DeliveryStats;
  scoredBy: 'llm' | 'none';
  scoredAt: string;
}

// ---------------------------------------------------------------------------
// Privacy policy change notice
// ---------------------------------------------------------------------------

/**
 * An upcoming change to the privacy policy, announced in the app before it
 * takes effect. Set as `PRIVACY_NOTICE` in src/lib/legal.ts.
 */
export interface PrivacyNotice {
  /** Unique per notice; a user's dismissal is stored against it. */
  id: string;
  /** When the change takes effect, as the banner says it, e.g. "December 1, 2026". */
  effective: string;
  /** One plain sentence on what changes. */
  summary: string;
}
