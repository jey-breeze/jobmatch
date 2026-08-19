import type { ApplicationStage, DecisionAction } from '@/lib/types';

/**
 * Which tracker stage a feed decision seeds — or null when the decision
 * doesn't touch the tracker at all.
 *
 * `applied` seeds the Applied column. `approve` and `save` both seed the Saved
 * column — they're the "interested / shortlisted" signals, which is exactly
 * what Saved represents (real usage skews heavily to `approve`, so leaving it
 * out left the tracker empty). Only `deny` seeds nothing. The caller applies
 * this advance-only — a returned stage never downgrades a card that's already
 * further along (docs/STRUCTURE-BUILD-SPEC.md §8).
 */
export function stageForDecision(action: DecisionAction): ApplicationStage | null {
  switch (action) {
    case 'applied':
      return 'applied';
    case 'approve':
    case 'save':
      return 'saved';
    default:
      return null;
  }
}
