/**
 * Deterministic feature scorer.
 *
 * This is the backbone of matching: it runs with no API key, produces the
 * cold-start baseline, and — once per-user weights have been learned — produces
 * the learned score too. Same function, different weights.
 */

import {
  FEATURE_NAMES,
  type Dealbreaker,
  type FeatureName,
  type FeatureVector,
  type FeatureWeights,
  type ScoreExplanation,
  type TokenAffinities,
} from '@/lib/types';

/**
 * Starting weights, before any learning. Title and skills dominate because they
 * are the signals users actually react to; recency is a light tiebreaker.
 */
export const DEFAULT_WEIGHTS: FeatureWeights = {
  title_match: 3.0,
  seniority_match: 1.5,
  experience_match: 1.8,
  education_match: 1.0,
  industry_match: 1.0,
  location_match: 1.2,
  remote_match: 1.5,
  salary_match: 1.3,
  company_size_match: 0.5,
  skills_match: 2.0,
  // The heaviest factor: whether the candidate actually has what the posting
  // asks for. Title and pay say whether they WANT the job; this says whether
  // they can GET it, and a feed that ignores it ranks long shots as strong.
  requirements_match: 3.5,
  recency: 0.6,
};

export const MIN_WEIGHT = 0.05;
export const MAX_WEIGHT = 8;

const FEATURE_LABELS: Record<FeatureName, string> = {
  title_match: 'Title',
  seniority_match: 'Seniority',
  experience_match: 'Experience',
  education_match: 'Education',
  industry_match: 'Industry',
  location_match: 'Location',
  remote_match: 'Remote fit',
  salary_match: 'Salary',
  company_size_match: 'Company size',
  skills_match: 'Skills',
  requirements_match: 'Requirements',
  recency: 'Freshness',
};

function describe(feature: FeatureName, value: number): string {
  const label = FEATURE_LABELS[feature];
  if (value >= 0.8) return `${label}: strong match`;
  if (value >= 0.6) return `${label}: good match`;
  if (value >= 0.4) return `${label}: partial / unknown`;
  if (value >= 0.2) return `${label}: weak match`;
  return `${label}: poor match`;
}

/** Fill in any missing/invalid weights so a corrupt stored blob can't break scoring. */
export function normalizeWeights(input: Partial<FeatureWeights> | null | undefined): FeatureWeights {
  const out = { ...DEFAULT_WEIGHTS };
  if (!input) return out;
  for (const name of FEATURE_NAMES) {
    const v = input[name];
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[name] = Math.max(MIN_WEIGHT, Math.min(MAX_WEIGHT, v));
    }
  }
  return out;
}

/** Multiplier applied when the job trips deal-breakers the user declared. */
export function dealbreakerPenalty(hits: Dealbreaker[]): number {
  if (hits.length === 0) return 1;
  return Math.max(0.08, Math.pow(0.4, hits.length));
}

export interface HeuristicScore {
  /** 0-100 integer. */
  score: number;
  explanations: ScoreExplanation[];
}

/**
 * Weighted mean of the feature vector, scaled to 0-100, then reduced by any
 * deal-breaker penalty. Explanations carry each feature's share of the final
 * score in points, so the UI can show "why this matched".
 */
export function scoreWithWeights(
  features: FeatureVector,
  weights: FeatureWeights,
  dealbreakers: Dealbreaker[] = [],
  tokenBonus = 0,
): HeuristicScore {
  const totalWeight = FEATURE_NAMES.reduce((sum, n) => sum + weights[n], 0);
  if (totalWeight <= 0) return { score: 0, explanations: [] };

  const weightedSum = FEATURE_NAMES.reduce(
    (sum, n) => sum + weights[n] * features[n],
    0,
  );
  const penalty = dealbreakerPenalty(dealbreakers);
  const base = (weightedSum / totalWeight) * 100;
  const raw = (base + tokenBonus) * penalty;
  const score = Math.max(0, Math.min(100, Math.round(raw)));

  const explanations: ScoreExplanation[] = FEATURE_NAMES.map((n) => ({
    feature: n,
    value: Number(features[n].toFixed(3)),
    weight: Number(weights[n].toFixed(3)),
    contribution: Number(
      (((weights[n] * features[n]) / totalWeight) * 100 * penalty).toFixed(2),
    ),
    note: describe(n, features[n]),
  })).sort((a, b) => b.contribution - a.contribution);

  return { score, explanations };
}

/**
 * Per-token affinity contribution, in score points. Clamped so a single
 * strongly-liked company can nudge but never dominate the feature signal.
 */
export function tokenBonusFor(
  tokens: string[],
  affinities: TokenAffinities,
  /**
   * Tokens never counted against the job: the words of the user's own target
   * titles (wantedTitleWords). Their positive affinity still counts. Without
   * this, denying "People Operations Coordinator" a few times lowered
   * "operations" and "coordinator" for someone looking for exactly that, and
   * every plain Operations Coordinator job paid for it.
   */
  protectedTokens?: ReadonlySet<string>,
): number {
  let sum = 0;
  for (const t of tokens) {
    const a = affinities[t];
    if (typeof a !== 'number' || !Number.isFinite(a)) continue;
    if (a < 0 && protectedTokens?.has(t)) continue;
    sum += a;
  }
  return Math.max(-15, Math.min(15, sum * 12));
}

/** Short human sentence summarising the top drivers of a score. */
export function summarize(
  explanations: ScoreExplanation[],
  dealbreakers: Dealbreaker[],
): string {
  const top = explanations.filter((e) => e.value >= 0.6).slice(0, 3);
  const weak = explanations.filter((e) => e.value < 0.3).slice(0, 2);

  const parts: string[] = [];
  if (top.length > 0) {
    parts.push(`Strong on ${top.map((e) => FEATURE_LABELS[e.feature].toLowerCase()).join(', ')}`);
  }
  if (weak.length > 0) {
    parts.push(`weaker on ${weak.map((e) => FEATURE_LABELS[e.feature].toLowerCase()).join(', ')}`);
  }
  if (dealbreakers.length > 0) {
    parts.push(`flags your deal-breakers: ${dealbreakers.join(', ').replace(/_/g, ' ')}`);
  }
  return parts.length > 0 ? `${parts.join('; ')}.` : 'Limited signal on this listing.';
}
