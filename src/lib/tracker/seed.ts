import type { ApplicationStage, DecisionAction } from '@/lib/types';

/**
 * Which tracker stage a feed decision seeds — or null when the decision
 * doesn't touch the tracker at all.
 *
 * `applied` seeds the Applied column, `save` seeds the Saved column, `deny`
 * seeds nothing. The caller applies this advance-only — a returned stage never
 * downgrades a card already further along (docs/STRUCTURE-BUILD-SPEC.md §8).
 */
export function stageForDecision(action: DecisionAction): ApplicationStage | null {
  switch (action) {
    case 'applied':
      return 'applied';
    case 'save':
      return 'saved';
    default:
      return null;
  }
}
