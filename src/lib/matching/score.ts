/**
 * Scoring orchestration: cold start blended with the learned model.
 *
 *   final = coldStart * (1 - blend) + learned * blend
 *
 * `coldStart` is the LLM score when a key is configured, otherwise the
 * deterministic heuristic. `blend` ramps from 0 to 0.8 as the user makes
 * decisions, so early scores are trustworthy and later ones reflect what the
 * user has actually approved, saved, and applied to.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import {
  type Job,
  type MatchProfile,
  type MatchResult,
  type Profile,
  type ResumeSignal,
  type ScoreSource,
  type ScoringState,
  type TokenAffinities,
} from '@/lib/types';
import { detectDealbreakers, extractFeatures, learningTokens } from './features';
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

export const MAX_LEARNED_BLEND = 0.8;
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

export interface ColdStart {
  score: number;
  reasoning: string;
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
  const bonus = tokenBonusFor(tokens, state.token_affinities);
  const learned = scoreWithWeights(features, state.weights, dealbreakers, bonus);

  const blend = learnedBlend(state.decision_count);
  const baseScore = coldStart?.score ?? heuristic.score;
  const score = Math.max(
    0,
    Math.min(100, Math.round(baseScore * (1 - blend) + learned.score * blend)),
  );

  let scored_by: ScoreSource;
  if (blend >= 0.15) scored_by = 'learned';
  else if (coldStart) scored_by = 'llm';
  else scored_by = 'heuristic';

  const reasoning =
    coldStart?.reasoning?.trim() || summarize(learned.explanations, dealbreakers);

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
    },
  };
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
      .select('parsed, parse_status')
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
  // this is the one place scoring reads the résumé from — anywhere else and
  // the feed would score against a profile the user has already fixed.
  const overrides = readOverrides((profile as Profile).resume_overrides);
  const corrected = Object.keys(overrides).length > 0;

  // A correction on its own is a signal: someone who typed their own years
  // after a failed parse should be scored on them, not on nothing.
  const signal: ResumeSignal | null =
    parsed || corrected ? mergeSignal(parsed, overrides) : null;

  return { profile: profile as Profile, resume: signal };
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
 * Target titles are user-entered and PostgREST's or() syntax is comma/paren
 * delimited, so each term is reduced to alphanumerics/space/&/- before being
 * wrapped as an ilike pattern. That both prevents filter-injection and keeps a
 * stray comma in a title from silently breaking the query.
 */
export function buildTitleFilter(targetTitles: string[]): string | null {
  const patterns = new Set<string>();
  for (const raw of targetTitles) {
    const cleaned = raw
      .replace(/[^a-zA-Z0-9 &-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 2) continue;
    patterns.add(`title.ilike.*${cleaned}*`);
  }
  if (patterns.size === 0) return null;
  return [...patterns].join(',');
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

  const { data: scored } = await supabase
    .from('job_matches')
    .select('job_id')
    .eq('user_id', userId);
  const scoredIds = new Set((scored ?? []).map((r) => r.job_id));

  // Prefer jobs that match the user's target titles; only if they have no
  // usable titles do we fall back to scoring the newest jobs regardless.
  const titleFilter = buildTitleFilter(matchProfile.profile.target_titles ?? []);

  let jobQuery = supabase.from('jobs').select('*').eq('is_open', true);
  if (titleFilter) {
    jobQuery = jobQuery.or(titleFilter);
  }

  const { data: jobs } = await jobQuery
    .order('posted_at', { ascending: false, nullsFirst: false })
    .limit(limit + scoredIds.size);

  const pending = (jobs ?? []).filter((j) => !scoredIds.has(j.id)).slice(0, limit);
  if (pending.length === 0) return 0;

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

  const rows = [];
  for (const job of pending) {
    const coldStart = llmEligible.has(job.id)
      ? await scoreJobWithLlm(job as unknown as Job, matchProfile)
      : null;
    const result = computeMatch(job as unknown as Job, matchProfile, state, coldStart);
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
 * Recompute every stored match for a user against the current profile, résumé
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

  let after: string | null = null;
  let total = 0;

  for (;;) {
    const room = limit === null ? RESCORE_PAGE : Math.min(RESCORE_PAGE, limit - total);
    if (room <= 0) break;

    let query = supabase
      .from('job_matches')
      .select('job_id, signals, jobs(*)')
      .eq('user_id', userId)
      .order('job_id', { ascending: true })
      .limit(room);
    if (after !== null) query = query.gt('job_id', after);

    const { data: matches, error: readError } = await query;
    if (readError) throw new Error(`Failed to read matches for rescore: ${readError.message}`);
    if (!matches || matches.length === 0) break;

    const lastId = matches[matches.length - 1].job_id;

    const rows = [];
    for (const m of matches) {
      const job = m.jobs as unknown as Job | null;
      if (!job) continue;

      const prior = m.signals as { llm_score?: number } | null;
      const coldStart =
        typeof prior?.llm_score === 'number'
          ? { score: prior.llm_score, reasoning: '' }
          : null;

      const result = computeMatch(job, matchProfile, state, coldStart);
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
      total += rows.length;
    }

    // No cursor to advance on means we would refetch the same page forever.
    if (lastId === null || matches.length < room) break;
    after = lastId;
  }

  return total;
}
