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
  type FeatureVector,
  type FeatureWeights,
  type Job,
  type ScoringState,
  type TokenAffinities,
} from '@/lib/types';
import { extractFeatures, learningTokens } from './features';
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
): ScoringState {
  const { target, rate } = DECISION_SIGNALS[action];

  const bonus = tokenBonusFor(tokens, state.token_affinities);
  const predicted = scoreWithWeights(features, state.weights, [], bonus).score / 100;
  const error = target - predicted;

  const weights: FeatureWeights = { ...state.weights };
  for (const name of FEATURE_NAMES) {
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

/**
 * Record the learning effect of a decision and rescore the user's feed so the
 * change is immediately visible. The `decisions` row itself is inserted by the
 * caller (it is an append-only log).
 */
export async function applyDecisionLearning(
  supabase: SupabaseClient<Database>,
  userId: string,
  jobId: string,
  action: DecisionAction,
): Promise<void> {
  const [{ data: job }, matchProfile, state] = await Promise.all([
    supabase.from('jobs').select('*').eq('id', jobId).maybeSingle(),
    loadMatchProfile(supabase, userId),
    loadScoringState(supabase, userId),
  ]);

  if (!job || !matchProfile) return;

  // Learn from the job as it was scored. Scoring attaches the user's AI
  // requirement verdicts before extracting features; without them here, the
  // requirements feature fell back to word matching, and the model learned
  // from a number the user never saw. loadVerdicts never throws and returns
  // nothing when there are none, so this still works with no key.
  const verdicts = await loadVerdicts(supabase, userId, matchProfile.resumeId, [jobId]);
  const own = verdicts.get(jobId);
  const scoredJob: Parameters<typeof extractFeatures>[0] = own
    ? { ...(job as unknown as Job), user_verdicts: own }
    : (job as unknown as Job);

  const features = extractFeatures(scoredJob, matchProfile);
  const tokens = learningTokens(job as unknown as Job);
  const next = applyDecision(state, features, tokens, action);

  const { error } = await supabase.from('scoring_weights').upsert(
    {
      user_id: userId,
      weights: next.weights as unknown as Database['public']['Tables']['scoring_weights']['Insert']['weights'],
      token_affinities:
        next.token_affinities as unknown as Database['public']['Tables']['scoring_weights']['Insert']['token_affinities'],
      decision_count: next.decision_count,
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
