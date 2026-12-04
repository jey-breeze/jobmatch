import { describe, expect, it } from 'vitest';
import { stageForDecision, stagesClearedBy } from '../seed';

describe('stageForDecision', () => {
  it('seeds a card at "applied" when the user applies', () => {
    expect(stageForDecision('applied')).toBe('applied');
  });

  it('seeds a card at "saved" when the user saves', () => {
    expect(stageForDecision('save')).toBe('saved');
  });

  it('does not touch the tracker for a deny', () => {
    expect(stageForDecision('deny')).toBeNull();
  });
});

describe('stagesClearedBy', () => {
  it('un-saving takes only a card still at Saved', () => {
    expect(stagesClearedBy('save')).toEqual(['saved']);
  });

  it('removing from Applied takes a card at Saved or Applied, never one further along', () => {
    const stages = stagesClearedBy('applied');
    expect(stages).toEqual(['saved', 'applied']);
    for (const later of ['interview', 'offer', 'closed'] as const) expect(stages).not.toContain(later);
  });
});
