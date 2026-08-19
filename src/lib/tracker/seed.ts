import type { ApplicationStage, DecisionAction } from '@/lib/types';

/**
 * Which tracker stage a feed decision seeds — or null when the decision
 * doesn't touch the tracker at all.
 *
 * Only `save` and `applied` create or advance a card. `approve` and `deny` are
 * feed-side signals that deliberately do NOT seed the tracker in v1: a card,
 * once on the board, is managed there (docs/STRUCTURE-BUILD-SPEC.md §8). The
 * caller applies this advance-only — a returned stage never downgrades a card
 * that's already further along.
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
