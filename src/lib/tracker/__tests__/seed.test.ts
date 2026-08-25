import { describe, expect, it } from 'vitest';
import { stageForDecision } from '../seed';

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
