/**
 * Scoring orchestration: cold start blended with the learned model.
 *
 *   final = coldStart * (1 - blend) + learned * blend
 *
 * `coldStart` is the LLM score when a key is configured, otherwise the
 * deterministic heuristic. `blend` ramps from 0 to 0.8 as the user makes
 * decisions, so early scores are trustworthy and later ones reflect what the
 * user has actually saved and applied to.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import {
  type Job,
  type MatchProfile,
  type MatchResult,
  type Profile,
  type ResumeSignal,
  type RequirementVerdict,
  type ScoreSource,
  type ScoringState,
  type TokenAffinities,
} from '@/lib/types';
import { detectDealbreakers, extractFeatures, jobIsAbroad, jobQualificationRows, learningTokens, wantedTitleWords } from './features';
import { metCount, MIN_ROWS_FOR_CEILING, requirementsCeiling, type RequirementRow } from './requirements';
import {
  DEFAULT_WEIGHTS,
  normalizeWeights,
  scoreWithWeights,
  summarize,
  tokenBonusFor,
} from './heuristic';
import { scoreJobWithLlm } from './llm';
import { claimLlmCalls, LLM_SCORE_TOP_N } from './llmBudget';
import { mergeSignal, readOverrides } from '@/lib/resume/signal-merge';
import { placeFit } from '@/lib/location/place';
import { titleTiers } from './title-tiers';

export const MAX_LEARNED_BLEND = 0.8;
/** Highest score a job in another country can show: below "Good" (60), so it reads as Low. */
export const ABROAD_CEILING = 50;
/** Decisions at which the learned model reaches half its maximum influence. */
export const BLEND_HALF_LIFE = 6;

/**
 * How much the learned model counts, given how many decisions we've seen.
 *
 * Saturating curve rather than a linear ramp: the first few decisions have to
 * move the feed visibly (otherwise the learning looks broken), but the learned
 * model never fully displaces the cold-start score.
 *
 *   1 decision  -> 0.11    5 decisions -> 0.36    25 decisions -> 0.65
 */
export function learnedBlend(decisionCount: number): number {
  if (decisionCount <= 0) return 0;
  return (MAX_LEARNED_BLEND * decisionCount) / (decisionCount + BLEND_HALF_LIFE);
}

/**
 * Share of the base score the LLM's first impression keeps once the posting's
 * requirements are known.
 *
 * The first impression is written from the description and the profile before
 * the requirements are read. It used to REPLACE the whole formula, so for the
 * jobs it scored (the most promising ones) the requirements factor, the
 * heaviest in the formula, counted for nothing and only the ceiling applied.
 * Once the checklist exists, the formula is the better grounded of the two, so
 * the first impression becomes one input rather than the answer. Before that,
 * it is the best information there is and is used as is.
 */
export const COLD_START_WEIGHT_ONCE_READ = 0.35;

export interface ColdStart {
  score: number;
  reasoning: string;
  /**
   * coldStartKey() of the profile and resume the score was made from. A stored
   * first impression is reused only while this still matches; see
   * reusableColdStart.
   */
  key?: string;
}

/** FNV-1a, 32 bit, as hex. Short and stable; not for security. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * A fingerprint of everything the LLM first impression is shown about the
 * candidate (see describeProfile in llm.ts), plus which resume it was.
 *
 * Rescoring reuses a stored first impression rather than paying for a new
 * one. Without this check it reused it forever: change your target titles,
 * salary floor or resume, and the jobs it had scored kept a number made for
 * the old you. Keep this in step with describeProfile: a field it shows the
 * model belongs here too.
 */
export function coldStartKey({ profile, resume, resumeId }: MatchProfile): string {
  return fnv1a(
    stableStringify({
      target_titles: profile.target_titles ?? [],
      seniority: profile.seniority ?? [],
      industries: profile.industries ?? [],
      locations: profile.locations ?? [],
      remote_modes: profile.remote_modes ?? [],
      min_salary: profile.min_salary ?? null,
      salary_currency: profile.salary_currency ?? null,
      company_sizes: profile.company_sizes ?? [],
      dealbreakers: profile.dealbreakers ?? [],
      resume_id: resumeId ?? null,
      resume: resume
        ? {
            years_experience: resume.years_experience ?? null,
            seniority: resume.seniority ?? null,
            titles: (resume.titles ?? []).slice(0, 8),
            skills: (resume.skills ?? []).slice(0, 30),
            industries: resume.industries ?? [],
          }
        : null,
    }),
  );
}

/**
 * The stored first impression, if it was made for the profile scored now.
 * Rows from before the key existed carry none and are treated as stale: the
 * formula takes over, which is what a stale first impression should give way
 * to anyway.
 */
export function reusableColdStart(storedSignals: unknown, currentKey: string): ColdStart | null {
  const prior = storedSignals as { llm_score?: unknown; llm_key?: unknown } | null;
  if (typeof prior?.llm_score !== 'number') return null;
  if (prior.llm_key !== currentKey) return null;
  return { score: prior.llm_score, reasoning: '', key: currentKey };
}

/**
 * The user's wanted title words, worked out once per profile: computeMatch
 * runs for every job in a rescore, thousands at a time.
 */
const wantedWordsCache = new WeakMap<MatchProfile, Set<string>>();
function wantedTitleWordsFor(matchProfile: MatchProfile): Set<string> {
  let words = wantedWordsCache.get(matchProfile);
  if (!words) {
    words = wantedTitleWords(matchProfile.profile.target_titles ?? []);
    wantedWordsCache.set(matchProfile, words);
  }
  return words;
}

/** Pure: everything needed to produce a match, with no I/O. */
export function computeMatch(
  job: Parameters<typeof extractFeatures>[0],
  matchProfile: MatchProfile,
  state: ScoringState,
  coldStart?: ColdStart | null,
): MatchResult {
  const features = extractFeatures(job, matchProfile);
  const dealbreakers = detectDealbreakers(job, matchProfile.profile);

  const heuristic = scoreWithWeights(features, DEFAULT_WEIGHTS, dealbreakers);

  const tokens = learningTokens(job);
  const bonus = tokenBonusFor(tokens, state.token_affinities, wantedTitleWordsFor(matchProfile));
  const learned = scoreWithWeights(features, state.weights, dealbreakers, bonus);

  const blend = learnedBlend(state.decision_count);

  // The same rows the card shows. "Known" uses the ceiling's own bar: one or
  // two rows from the posting's bare facts (a degree, a years number) are too
  // thin to stand in for a read posting, so until there are enough to cap a
  // score, the first impression keeps the say it always had.
  const rows = jobQualificationRows(job, matchProfile);
  const requirementsKnown = rows.length >= MIN_ROWS_FOR_CEILING;

  // The LLM first impression is the base score only while the requirements
  // are unknown; after that it is one input. See COLD_START_WEIGHT_ONCE_READ.
  const baseScore = !coldStart
    ? heuristic.score
    : requirementsKnown
      ? coldStart.score * COLD_START_WEIGHT_ONCE_READ + heuristic.score * (1 - COLD_START_WEIGHT_ONCE_READ)
      : coldStart.score;

  // The requirements ceiling applies last, to the blended score, so neither
  // the learned model nor an LLM cold-start score can lift a job the candidate
  // mostly does not qualify for back above it.
  const ceiling = requirementsCeiling(rows);
  // A job in another country can't be a strong match however well the rest
  // fits: remote or not, it usually needs the right to work there. Location
  // is a light factor in the formula, so this is a ceiling rather than a
  // weight.
  const locationCeiling = jobIsAbroad(job, matchProfile) ? ABROAD_CEILING : 100;
  const uncapped = Math.round(baseScore * (1 - blend) + learned.score * blend);
  const score = Math.max(0, Math.min(ceiling, locationCeiling, uncapped));

  let scored_by: ScoreSource;
  if (blend >= 0.15) scored_by = 'learned';
  else if (coldStart) scored_by = 'llm';
  else scored_by = 'heuristic';

  const reasoning = explainMatch({
    rows,
    requirementsKnown,
    uncapped,
    ceiling,
    locationCeiling,
    // The first impression's own words, only while it is all we know. It was
    // written before the requirements were read, so once they are it can
    // contradict the checklist ("everything lines up" beside "4 of 9 met").
    firstImpression: requirementsKnown ? null : coldStart?.reasoning?.trim() || null,
    formulaSummary: summarize(learned.explanations, dealbreakers),
  });

  return {
    score,
    reasoning,
    scored_by,
    signals: {
      features,
      explanations: learned.explanations,
      dealbreakers_hit: dealbreakers,
      learned_blend: Number(blend.toFixed(3)),
      heuristic_score: heuristic.score,
      ...(coldStart ? { llm_score: coldStart.score } : {}),
      ...(coldStart?.key ? { llm_key: coldStart.key } : {}),
      ...(ceiling < 100 ? { requirements_ceiling: ceiling } : {}),
      ...(locationCeiling < 100 ? { location_ceiling: locationCeiling } : {}),
    },
  };
}

export interface ExplainInput {
  rows: RequirementRow[];
  requirementsKnown: boolean;
  /** The score before either ceiling. */
  uncapped: number;
  ceiling: number;
  locationCeiling: number;
  /** The LLM first impression's reasoning, or null once it no longer applies. */
  firstImpression: string | null;
  /** summarize() of the formula's strong and weak factors. */
  formulaSummary: string;
}

/**
 * Pure: the sentence shown under the score.
 *
 * Built from the same rows and ceilings that produced the number, so the text
 * and the number cannot disagree. It leads with the checklist when there is
 * one, says so when a ceiling is what set the score, and only then adds the
 * softer factors.
 */
export function explainMatch(input: ExplainInput): string {
  const { rows, requirementsKnown, uncapped, ceiling, locationCeiling, firstImpression, formulaSummary } = input;
  const sentences: string[] = [];

  if (requirementsKnown && rows.length > 0) {
    const { met, total } = metCount(rows);
    const unclear = rows.filter((r) => r.status === 'unknown').length;
    sentences.push(
      unclear > 0
        ? `You meet ${met} of ${total} listed requirements; ${unclear} ${unclear === 1 ? "isn't" : "aren't"} clear from your resume.`
        : `You meet ${met} of ${total} listed requirements.`,
    );
  }

  // Which cap actually set the score, if either did. The lower one wins.
  const cap = Math.min(ceiling, locationCeiling);
  if (uncapped > cap) {
    sentences.push(
      locationCeiling <= ceiling
        ? `It's in another country, which usually needs the right to work there, so it's capped at ${locationCeiling}.`
        : `That caps this match at ${ceiling}.`,
    );
  }

  sentences.push(firstImpression ?? formulaSummary);
  return sentences.join(' ');
}

/**
 * Pure: rank jobs by the deterministic heuristic and return the ids of the
 * top `topN` — the pool eligible for an LLM refinement. Cheap enough to run
 * over every pending job so the LLM budget goes to the most promising ones
 * first, rather than whichever happened to be fetched first.
 */
export function selectLlmCandidates(
  jobs: Job[],
  matchProfile: MatchProfile,
  topN: number,
): string[] {
  return jobs
    .map((job) => {
      const features = extractFeatures(job, matchProfile);
      const dealbreakers = detectDealbreakers(job, matchProfile.profile);
      return { id: job.id, score: scoreWithWeights(features, DEFAULT_WEIGHTS, dealbreakers).score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)
    .map((r) => r.id);
}

// ---------------------------------------------------------------- loaders

export async function loadMatchProfile(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<MatchProfile | null> {
  const [{ data: profile }, { data: resume }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase
      .from('resumes')
      .select('id, parsed, parse_status, raw_text')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!profile) return null;

  const parsed =
    resume?.parse_status === 'parsed' && resume.parsed && typeof resume.parsed === 'object'
      ? (resume.parsed as Partial<ResumeSignal>)
      : null;

  // Corrections from Settings sit on top of the parse. Applied here because
  // this is the one place scoring reads the resume from — anywhere else and
  // the feed would score against a profile the user has already fixed.
  const overrides = readOverrides((profile as Profile).resume_overrides);
  const corrected = Object.keys(overrides).length > 0;

  // A correction on its own is a signal: someone who typed their own years
  // after a failed parse should be scored on them, not on nothing.
  const signal: ResumeSignal | null =
    parsed || corrected ? mergeSignal(parsed, overrides) : null;

  const resumeText =
    typeof resume?.raw_text === 'string' ? resume.raw_text.toLowerCase() : null;

  return { profile: profile as Profile, resume: signal, resumeText, resumeId: resume?.id ?? null };
}

export async function loadScoringState(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<ScoringState> {
  const { data } = await supabase
    .from('scoring_weights')
    .select('weights, token_affinities, decision_count')
    .eq('user_id', userId)
    .maybeSingle();

  return {
    weights: normalizeWeights(data?.weights as Partial<typeof DEFAULT_WEIGHTS> | null),
    token_affinities: (data?.token_affinities as TokenAffinities | null) ?? {},
    decision_count: data?.decision_count ?? 0,
  };
}

/** Ids per `.in()` filter, so a page of uuids stays well inside URL limits. */
const VERDICT_CHUNK = 100;

/**
 * This user's AI requirement verdicts for these jobs, by job id — only those
 * made against the resume that is active now.
 *
 * Never throws. Verdicts refine a score; they are not needed to produce one,
 * so a failed read (including the table not existing yet, between a deploy
 * and its migration) logs and falls back to word matching.
 */
export async function loadVerdicts(
  supabase: SupabaseClient<Database>,
  userId: string,
  resumeId: string | null | undefined,
  jobIds: readonly string[],
): Promise<Map<string, RequirementVerdict[]>> {
  const out = new Map<string, RequirementVerdict[]>();
  if (!resumeId || jobIds.length === 0) return out;

  for (let i = 0; i < jobIds.length; i += VERDICT_CHUNK) {
    const { data, error } = await supabase
      .from('requirement_verdicts')
      .select('job_id, verdicts')
      .eq('user_id', userId)
      .eq('resume_id', resumeId)
      .in('job_id', jobIds.slice(i, i + VERDICT_CHUNK));
    if (error) {
      console.error(`[score] requirement verdicts unavailable for ${userId}: ${error.message}`);
      return out;
    }
    for (const row of data ?? []) {
      if (Array.isArray(row.verdicts)) {
        out.set(row.job_id, row.verdicts as unknown as RequirementVerdict[]);
      }
    }
  }
  return out;
}

/** The job with this user's verdicts attached, for extractFeatures. */
function withVerdicts<T extends object>(
  job: T & { id: string },
  verdicts: Map<string, RequirementVerdict[]>,
): T & { id: string; user_verdicts?: RequirementVerdict[] } {
  const own = verdicts.get(job.id);
  return own ? { ...job, user_verdicts: own } : job;
}

// ---------------------------------------------------------------- scoring runs

/**
 * Builds a PostgREST `.or()` filter matching any job whose title contains one of
 * the user's target titles (case-insensitive substring). Returns null when
 * there's nothing usable, so the caller can fall back to scoring by recency
 * rather than filtering everything out and scoring zero jobs.
 *
 * Without this, scoreNewJobsForUser scored the newest jobs regardless of
 * relevance — so a user targeting "Customer Success" got whatever roles were
 * ingested most recently, and matching jobs sat unscored. Scoring by relevance
 * instead of recency is Phase 1 of the feed-quality work.
 *
 * Target titles are user-entered and end up inside an ILIKE pattern
 * (unscored_jobs_for_user), so each is reduced to letters, digits, spaces, &
 * and - first: no LIKE wildcards (% or _) and nothing else that could change
 * what the pattern means. Terms under two characters are dropped. An empty
 * result means no usable titles, and the caller falls back to recency.
 */
export function titleTerms(targetTitles: string[]): string[] {
  const terms = new Set<string>();
  for (const raw of targetTitles) {
    const cleaned = raw
      .replace(/[^a-zA-Z0-9 &-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 2) terms.add(cleaned);
  }
  return [...terms];
}

/**
 * How far past `limit` a scoring run looks for jobs in the user's places.
 * The picker returns the newest title matches from everywhere, so without
 * looking ahead a San Francisco user's run went to whichever cities posted
 * most recently, and the feed's location filter then hid most of them.
 */
const PLACE_LOOKAHEAD = 3;

/**
 * The jobs to score this run, in the user's places first.
 *
 * Jobs in their places (or remote, when they accept it) come first, then
 * those whose location can't be told, then the rest, each group keeping the
 * picker's newest first order. The run still fills up to `limit`, so jobs
 * elsewhere keep getting scored and the picker keeps moving through the
 * backlog instead of returning the same leftovers every night.
 */
export function pickByPlace<J extends { location: string | null; remote_mode: string | null }>(
  jobs: readonly J[],
  matchProfile: MatchProfile,
  limit: number,
): J[] {
  const rank = { match: 0, any: 0, unclear: 1, outside: 2 } as const;
  return jobs
    .map((job, i) => ({
      job,
      i,
      r: rank[
        placeFit({
          location: job.location,
          remoteMode: job.remote_mode,
          wanted: matchProfile.profile.locations,
          remoteModes: matchProfile.profile.remote_modes,
          abroad: jobIsAbroad(job, matchProfile),
        })
      ],
    }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.job);
}

type PickedJob = Database['public']['Tables']['jobs']['Row'];

/**
 * Up to `want` open jobs this user has no match for, best fit for their target
 * titles first (title-tiers.ts):
 *
 *   1. the exact title, newest first
 *   2-4. the title's words, then pairs of field words, then a lone field word,
 *        each only while there is room, and never a job already picked
 *   5. the newest jobs, only when 1-4 found nothing at all, so no account is
 *      left with nothing to score
 *
 * Before tiers 2 to 5, an account whose titles no job uses word for word was
 * scored on nothing, every night, with no error.
 */
async function pickUnscoredJobs(
  supabase: SupabaseClient<Database>,
  userId: string,
  targetTitles: string[],
  want: number,
): Promise<PickedJob[]> {
  const picked: PickedJob[] = [];
  const ids = new Set<string>();
  const take = (rows: PickedJob[] | null) => {
    for (const row of rows ?? []) {
      if (picked.length >= want || ids.has(row.id)) continue;
      ids.add(row.id);
      picked.push(row);
    }
  };

  const exact = titleTerms(targetTitles);
  if (exact.length > 0) {
    const { data, error } = await supabase.rpc('unscored_jobs_for_user', {
      p_user_id: userId,
      p_title_terms: exact,
      p_limit: want,
    });
    if (error) throw new Error(`Failed to pick jobs to score: ${error.message}`);
    take(data);
  }

  const plan = titleTiers(targetTitles);
  for (const tier of plan.tiers) {
    if (picked.length >= want) break;
    const { data, error } = await supabase.rpc('unscored_jobs_matching_words', {
      p_user_id: userId,
      p_word_groups: tier.groups,
      p_rank_words: plan.rankWords,
      p_exclude: [...ids],
      p_limit: want - picked.length,
    });
    if (error) throw new Error(`Failed to pick jobs to score (${tier.name}): ${error.message}`);
    take(data);
  }

  if (picked.length === 0) {
    const { data, error } = await supabase.rpc('unscored_jobs_for_user', {
      p_user_id: userId,
      p_title_terms: [],
      p_limit: want,
    });
    if (error) throw new Error(`Failed to pick jobs to score: ${error.message}`);
    take(data);
  }
  return picked;
}

/**
 * Score every job this user has no `job_matches` row for yet.
 * Uses the LLM for cold start when a key is configured, else the heuristic.
 */
export async function scoreNewJobsForUser(
  supabase: SupabaseClient<Database>,
  userId: string,
  opts: { limit?: number; useLlm?: boolean } = {},
): Promise<number> {
  const limit = opts.limit ?? 100;

  const matchProfile = await loadMatchProfile(supabase, userId);
  if (!matchProfile) return 0;

  const state = await loadScoringState(supabase, userId);

  // Open jobs this user has no match for yet, best fit for their target
  // titles first (pickUnscoredJobs). Picked inside the database: reading the user's matches through PostgREST stopped at 1,000
  // rows, so past that the run re-scored jobs they already had and their feed
  // stopped filling. Captured jobs (CAPTURED_ORIGIN) are left out there too;
  // the capture route scores them for their owner alone.
  //
  // With places chosen, it reads further ahead and scores jobs in those
  // places first (pickByPlace).
  const hasPlaces = matchProfile.profile.locations.length > 0;
  const picked = await pickUnscoredJobs(
    supabase,
    userId,
    matchProfile.profile.target_titles ?? [],
    hasPlaces ? Math.min(limit * PLACE_LOOKAHEAD, 1000) : limit,
  );
  if (picked.length === 0) return 0;
  const pending = hasPlaces ? pickByPlace(picked, matchProfile, limit) : picked;

  const verdicts = await loadVerdicts(
    supabase,
    userId,
    matchProfile.resumeId,
    pending.map((j) => j.id),
  );

  // Heuristic-score everything first — cheap, deterministic, no I/O — then gate
  // the expensive LLM refinement to the most promising candidates, and only as
  // many as today's per-user budget grants. Without this, one account can spend
  // uncapped by re-triggering ingestion (see docs/SECURITY.md).
  let llmEligible = new Set<string>();
  if (opts.useLlm) {
    const candidateIds = selectLlmCandidates(
      pending as unknown as Job[],
      matchProfile,
      LLM_SCORE_TOP_N,
    );
    const claim = await claimLlmCalls(supabase, userId, candidateIds.length);
    if (claim.error) {
      // Scoring still completes on the heuristic path — every job gets a
      // score either way — but a run that silently skipped its LLM
      // refinement is a fact worth having in the log.
      console.error(`[score] LLM refinement skipped for ${userId}: ${claim.error}`);
    }
    llmEligible = new Set(candidateIds.slice(0, claim.granted));
  }

  const key = coldStartKey(matchProfile);
  const rows = [];
  for (const job of pending) {
    const llm = llmEligible.has(job.id)
      ? await scoreJobWithLlm(job as unknown as Job, matchProfile)
      : null;
    const coldStart: ColdStart | null = llm ? { score: llm.score, reasoning: llm.reasoning, key } : null;
    const result = computeMatch(
      withVerdicts(job as unknown as Job, verdicts),
      matchProfile,
      state,
      coldStart,
    );
    rows.push({
      user_id: userId,
      job_id: job.id,
      score: result.score,
      reasoning: result.reasoning,
      signals: result.signals as unknown as Database['public']['Tables']['job_matches']['Insert']['signals'],
      scored_by: result.scored_by,
      model: result.model ?? null,
    });
  }

  const { error } = await supabase
    .from('job_matches')
    .upsert(rows, { onConflict: 'user_id,job_id' });
  if (error) throw new Error(`Failed to persist job matches: ${error.message}`);

  return rows.length;
}

/**
 * Recompute scores for jobs the user has already been shown, using the current
 * learned state. Called after a decision so the nudge is immediately visible.
 * Reuses the stored cold-start score rather than re-calling the LLM.
 */
/** Rows per page. Scoring reads job descriptions, so pages stay small. */
const RESCORE_PAGE = 250;

/**
 * JSON with keys in a fixed order, at every depth.
 *
 * Needed because the stored signals come back from Postgres, which normalises
 * jsonb key order, while a freshly computed one carries insertion order. A
 * plain JSON.stringify comparison would call every row changed and skip
 * nothing.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    .join(',')}}`;
}

/**
 * Whether a recomputed signal blob matches the stored one.
 *
 * Deliberately strict. A false "same" skips a write that was needed and
 * leaves a stale score on screen; a false "different" only writes a row that
 * did not need writing, which is exactly what happened before this existed.
 * When in doubt this must say different.
 */
export function sameSignals(stored: unknown, fresh: unknown): boolean {
  return stableStringify(stored) === stableStringify(fresh);
}

/**
 * Recompute every stored match for a user against the current profile, resume
 * signal and learned weights.
 *
 * Paginates by `job_id`. It used to take `limit = 300` and issue one query,
 * which quietly did the wrong thing in two ways: a user with more than 300
 * matches kept stale scores on the remainder — so the feed sorted fresh scores
 * against old ones — and lifting the cap without paging would have hit
 * PostgREST's silent 1000-row ceiling and looked like it worked.
 *
 * `limit` is now opt-in and means "stop after this many"; the default is every
 * match the user has.
 */
export async function rescoreExistingMatches(
  supabase: SupabaseClient<Database>,
  userId: string,
  limit: number | null = null,
): Promise<number> {
  const matchProfile = await loadMatchProfile(supabase, userId);
  if (!matchProfile) return 0;

  const state = await loadScoringState(supabase, userId);
  const key = coldStartKey(matchProfile);

  let after: string | null = null;
  // Rows looked at, which is what the caller reports and what `limit` bounds.
  let examined = 0;
  // Rows actually written. Only interesting in the log.
  let written = 0;

  for (;;) {
    const room = limit === null ? RESCORE_PAGE : Math.min(RESCORE_PAGE, limit - examined);
    if (room <= 0) break;

    let query = supabase
      .from('job_matches')
      .select('job_id, score, signals, jobs(*)')
      .eq('user_id', userId)
      .order('job_id', { ascending: true })
      .limit(room);
    if (after !== null) query = query.gt('job_id', after);

    const { data: matches, error: readError } = await query;
    if (readError) throw new Error(`Failed to read matches for rescore: ${readError.message}`);
    if (!matches || matches.length === 0) break;

    const lastId = matches[matches.length - 1].job_id;
    const verdicts = await loadVerdicts(
      supabase,
      userId,
      matchProfile.resumeId,
      matches.map((m) => m.job_id),
    );

    const rows = [];
    for (const m of matches) {
      const job = m.jobs as unknown as Job | null;
      if (!job) continue;

      const coldStart = reusableColdStart(m.signals, key);

      const result = computeMatch(withVerdicts(job, verdicts), matchProfile, state, coldStart);

      // Writing back a row that did not change is most of the cost of a
      // rescore: measured at 400 matches, reads took ~2s and writing the
      // signals blobs took ~3.5s. Most edits move a subset — a currency
      // change moves nothing — and the old row is already in hand, so the
      // comparison is free.
      examined++;
      if (m.score === result.score && sameSignals(m.signals, result.signals)) continue;

      rows.push({
        user_id: userId,
        job_id: job.id,
        score: result.score,
        reasoning: result.reasoning,
        signals: result.signals as unknown as Database['public']['Tables']['job_matches']['Insert']['signals'],
        scored_by: result.scored_by,
      });
    }

    if (rows.length > 0) {
      const { error } = await supabase
        .from('job_matches')
        .upsert(rows, { onConflict: 'user_id,job_id' });
      if (error) throw new Error(`Failed to rescore matches: ${error.message}`);
      written += rows.length;
    }

    // No cursor to advance on means we would refetch the same page forever.
    if (lastId === null || matches.length < room) break;
    after = lastId;
  }

  if (examined > written) {
    console.info(`[score] rescored ${examined} for ${userId}, wrote ${written} that changed`);
  }

  // Examined, not written. Every one of them WAS rescored; most simply came
  // out the same. Returning the written count would make a no-op edit report
  // "rescored 0 matches", which reads as a failure.
  return examined;
}

/**
 * Rescore just these jobs for one user.
 *
 * Called right after a posting's requirements are read. Until then the job
 * was scored with no checklist to weigh — requirements_match sat at neutral
 * and no ceiling applied — so its score overstated fit. Rescoring the handful
 * on screen is cheap; a full rescoreExistingMatches would reread every match
 * the user has.
 *
 * Returns how many rows changed.
 */
export async function rescoreMatchesForJobs(
  supabase: SupabaseClient<Database>,
  userId: string,
  jobIds: string[],
): Promise<number> {
  if (jobIds.length === 0) return 0;

  const matchProfile = await loadMatchProfile(supabase, userId);
  if (!matchProfile) return 0;
  const state = await loadScoringState(supabase, userId);

  const { data: matches, error: readError } = await supabase
    .from('job_matches')
    .select('job_id, score, signals, jobs(*)')
    .eq('user_id', userId)
    .in('job_id', jobIds);
  if (readError) throw new Error(`Failed to read matches for rescore: ${readError.message}`);

  const verdicts = await loadVerdicts(supabase, userId, matchProfile.resumeId, jobIds);
  const key = coldStartKey(matchProfile);

  const rows = [];
  for (const m of matches ?? []) {
    const job = m.jobs as unknown as Job | null;
    if (!job) continue;

    const coldStart = reusableColdStart(m.signals, key);

    const result = computeMatch(withVerdicts(job, verdicts), matchProfile, state, coldStart);
    if (m.score === result.score && sameSignals(m.signals, result.signals)) continue;

    rows.push({
      user_id: userId,
      job_id: job.id,
      score: result.score,
      reasoning: result.reasoning,
      signals: result.signals as unknown as Database['public']['Tables']['job_matches']['Insert']['signals'],
      scored_by: result.scored_by,
    });
  }

  if (rows.length > 0) {
    const { error } = await supabase
      .from('job_matches')
      .upsert(rows, { onConflict: 'user_id,job_id' });
    if (error) throw new Error(`Failed to rescore matches: ${error.message}`);
  }
  return rows.length;
}
