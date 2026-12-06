/**
 * What a practice session should aim at, derived from the brief — nothing here
 * re-decides fit. Gaps and strengths are exactly the decision card's unmet and
 * met rows; weak features are the candidate-controlled match dimensions the
 * scorer rated low, so the questions can lean where the score actually suffers.
 *
 * Pure: given a brief and the feature vector, it returns the focus. No database.
 */

import type { RequirementRow } from '@/app/feed/decision-card';
import type { FeatureName, FeatureVector } from '@/lib/types';
import {
  CANDIDATE_CONTROLLED_FEATURES,
  gaps,
  strengths,
  type DocumentBrief,
} from '@/lib/documents/brief';

export interface CoachWeakFeature {
  name: FeatureName;
  label: string;
  value: number;
}

export interface CoachFocus {
  /** Asks the posting states that the resume does not meet. */
  gaps: RequirementRow[];
  /** Asks the resume clearly meets — the session's evidence to draw on. */
  strengths: RequirementRow[];
  /** Candidate-controlled features the scorer rated weak, worst first. */
  weakFeatures: CoachWeakFeature[];
}

/** Below this a candidate-controlled feature is weak enough to practise toward.
 *  Same threshold the resume tailor uses to choose what to sharpen. */
const WEAK_THRESHOLD = 0.6;
const MAX_WEAK_FEATURES = 4;

export function coachFocus(
  brief: DocumentBrief,
  features: Partial<FeatureVector> | null,
): CoachFocus {
  const weakFeatures = (
    Object.entries(CANDIDATE_CONTROLLED_FEATURES) as [FeatureName, string][]
  )
    .map(([name, label]) => ({ name, label, value: features?.[name] }))
    .filter((f): f is CoachWeakFeature => typeof f.value === 'number' && f.value < WEAK_THRESHOLD)
    .sort((a, b) => a.value - b.value)
    .slice(0, MAX_WEAK_FEATURES);

  return {
    gaps: gaps(brief.fit),
    strengths: strengths(brief.fit),
    weakFeatures,
  };
}
