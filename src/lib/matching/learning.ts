/**
 * The learning layer.
 *
 * Every decision nudges two things: per-feature weights (does this user care
 * more about salary than title?) and per-token affinities (do they keep saying
 * yes to "staff" roles, or no to a particular company?).
 *
 * `applied` is the strongest positive signal by a wide margin — clicking through
 * to apply costs the user real effort, so it moves the model ~2.5x harder than a
 * a simple save.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import {
  FEATURE_NAMES,
  type DecisionAction,
  type DenyReason,
  type FeatureName,
  type FeatureVector,
  type FeatureWeights,
  type Job,
  type ScoringState,
  type TokenAffinities,
} from '@/lib/types';
import { extractFeatures, learningTokens, tokenize } from './features';
import {
  DEFAULT_WEIGHTS,
  MAX_WEIGHT,
  MIN_WEIGHT,
  scoreWithWeights,
  tokenBonusFor,
} from './heuristic';
import { loadMatchProfile, loadScoringState, loadVerdicts, rescoreExistingMatches } from './score';

/** Target score (0-1) each action implies, and how hard it pulls. */
export const DECISION_SIGNALS: Record<DecisionAction, { target: number; rate: number }> = {
  applied: { target: 1.0, rate: 2.5 },
  save: { target: 0.65, rate: 0.6 },
  deny: { target: 0.05, rate: 1.0 },
};

export const FEATURE_LR = 0.35;
export const TOKEN_LR = 0.05;
export const MAX_AFFINITY = 0.5;

/**
 * What a deny reason says the job got wrong: the features and the token facets
 * (the prefix of a learning token, e.g. `title:`) the decision should teach.
 *
 * Without a reason, a deny teaches from everything about the job, so denying a
 * well-paid role in the wrong city lowered its title words and company along
 * with it. With one, only the part the reason names moves.
 */
export const DENY_REASON_SCOPE: Record<DenyReason, { features: FeatureName[]; tokens: string[] }> = {
  wrong_field: { features: ['title_match', 'skills_match', 'requirements_match'], tokens: ['title:'] },
  not_my_industry: { features: ['industry_match'], tokens: ['company:'] },
  wrong_company: { features: [], tokens: ['company:'] },
  too_senior: { features: ['seniority_match', 'experience_match'], tokens: ['seniority:'] },
  too_junior: { features: ['seniority_match', 'experience_match'], tokens: ['seniority:'] },
  comp_too_low: { features: ['salary_match'], tokens: [] },
  wrong_location: { features: ['location_match', 'remote_match'], tokens: ['remote:'] },
};

export interface DecisionContext {
  /** Why the user denied it, when they said. Empty means learn from everything. */
  reasons?: readonly DenyReason[];
  /**
   * Title words the user is looking for (their target titles). A deny never
   * lowers these: denying "People Operations Coordinator" for someone who
   * wants "Operations Coordinator" should count against "people", not against
   * the words they asked for.
   */
  wantedTitleWords?: ReadonlySet<string>;
}

/** The title tokens (`title:<word>`) for the words in these target titles. */
export function wantedTitleWords(targetTitles: readonly string[]): Set<string> {
  return new Set(targetTitles.flatMap((t) => tokenize(t)).map((w) => `title:${w}`));
}

/**
 * Online update. Pure — no I/O, fully unit-testable.
 *
 * Deal-breakers are deliberately excluded from the prediction here: they are a
 * hard rule the user declared, not something the model should learn around.
 */
export function applyDecision(
  state: ScoringState,
  features: FeatureVector,
  tokens: string[],
  action: DecisionAction,
  context: DecisionContext = {},
): ScoringState {
  const { target, rate } = DECISION_SIGNALS[action];

  const bonus = tokenBonusFor(tokens, state.token_affinities);
  const predicted = scoreWithWeights(features, state.weights, [], bonus).score / 100;
  const error = target - predicted;

  // Reasons only narrow a deny. Without any, everything is in scope.
  const reasons = action === 'deny' ? (context.reasons ?? []) : [];
  const scopedFeatures = reasons.length
    ? new Set(reasons.flatMap((r) => DENY_REASON_SCOPE[r].features))
    : null;
  const scopedTokenFacets = reasons.length ? reasons.flatMap((r) => DENY_REASON_SCOPE[r].tokens) : null;

  const weights: FeatureWeights = { ...state.weights };
  for (const name of FEATURE_NAMES) {
    if (scopedFeatures && !scopedFeatures.has(name)) continue;
    // Centering on 0.5 gives the right sign: a feature that was HIGH on a job
    // the user liked gains weight; a feature that was high on a denied job loses it.
    const delta = FEATURE_LR * rate * error * (features[name] - 0.5);
    weights[name] = Math.max(
      MIN_WEIGHT,
      Math.min(MAX_WEIGHT, weights[name] + delta),
    );
  }

  const token_affinities: TokenAffinities = { ...state.token_affinities };
  for (const token of tokens) {
    if (scopedTokenFacets && !scopedTokenFacets.some((facet) => token.startsWith(facet))) continue;
    if (action === 'deny' && error < 0 && context.wantedTitleWords?.has(token)) continue;
    const current = token_affinities[token] ?? 0;
    const next = current + TOKEN_LR * rate * error;
    token_affinities[token] = Math.max(-MAX_AFFINITY, Math.min(MAX_AFFINITY, next));
  }

  return {
    weights,
    token_affinities,
    decision_count: state.decision_count + 1,
  };
}

export interface LearnableDecision {
  jobId: string;
  action: DecisionAction;
  reasons?: readonly DenyReason[];
}

/**
 * Record the learning effect of one decision and rescore the user's feed so
 * the change is immediately visible. The `decisions` row itself is inserted by
 * the caller (it is an append-only log).
 */
export async function applyDecisionLearning(
  supabase: SupabaseClient<Database>,
  userId: string,
  jobId: string,
  action: DecisionAction,
  reasons: readonly DenyReason[] = [],
): Promise<void> {
  await applyDecisionsLearning(supabase, userId, [{ jobId, action, reasons }]);
}

/**
 * The learning effect of several decisions at once, in order, saved once, and
 * one rescore at the end. Denying twenty jobs one at a time would rescore the
 * whole feed twenty times.
 */
export async function applyDecisionsLearning(
  supabase: SupabaseClient<Database>,
  userId: string,
  decisions: readonly LearnableDecision[],
): Promise<void> {
  if (decisions.length === 0) return;
  const jobIds = [...new Set(decisions.map((d) => d.jobId))];

  const [{ data: jobs, error: jobsError }, matchProfile, initial] = await Promise.all([
    supabase.from('jobs').select('*').in('id', jobIds),
    loadMatchProfile(supabase, userId),
    loadScoringState(supabase, userId),
  ]);
  if (jobsError) throw new Error(`Failed to load jobs to learn from: ${jobsError.message}`);
  if (!jobs?.length || !matchProfile) return;
  const byId = new Map(jobs.map((j) => [j.id, j]));

  // Learn from each job as it was scored. Scoring attaches the user's AI
  // requirement verdicts before extracting features; without them here, the
  // requirements feature fell back to word matching, and the model learned
  // from a number the user never saw. loadVerdicts never throws and returns
  // nothing when there are none, so this still works with no key.
  const verdicts = await loadVerdicts(supabase, userId, matchProfile.resumeId, jobIds);
  const wanted = wantedTitleWords(matchProfile.profile.target_titles ?? []);

  let state = initial;
  for (const decision of decisions) {
    const job = byId.get(decision.jobId);
    if (!job) continue;
    const own = verdicts.get(decision.jobId);
    const scoredJob: Parameters<typeof extractFeatures>[0] = own
      ? { ...(job as unknown as Job), user_verdicts: own }
      : (job as unknown as Job);
    const features = extractFeatures(scoredJob, matchProfile);
    const tokens = learningTokens(job as unknown as Job);
    state = applyDecision(state, features, tokens, decision.action, {
      reasons: decision.reasons,
      wantedTitleWords: wanted,
    });
  }

  const { error } = await supabase.from('scoring_weights').upsert(
    {
      user_id: userId,
      weights: state.weights as unknown as Database['public']['Tables']['scoring_weights']['Insert']['weights'],
      token_affinities:
        state.token_affinities as unknown as Database['public']['Tables']['scoring_weights']['Insert']['token_affinities'],
      decision_count: state.decision_count,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) throw new Error(`Failed to update scoring weights: ${error.message}`);

  // Make the nudge visible right away.
  await rescoreExistingMatches(supabase, userId);
}

/** Wipe learned state back to defaults (Settings > reset learning). */
export async function resetLearning(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<void> {
  const { error } = await supabase.from('scoring_weights').upsert(
    {
      user_id: userId,
      weights: DEFAULT_WEIGHTS as unknown as Database['public']['Tables']['scoring_weights']['Insert']['weights'],
      token_affinities: {},
      decision_count: 0,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) throw new Error(`Failed to reset learning state: ${error.message}`);

  await rescoreExistingMatches(supabase, userId);
}
