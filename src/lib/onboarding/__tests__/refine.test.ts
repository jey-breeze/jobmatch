import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REFINE,
  barPercent,
  clampFloor,
  healthLine,
  receiptLine,
  targetNote,
  unlistedShareLabel,
  type RefineState,
} from '../refine';

function state(overrides: Partial<RefineState> = {}): RefineState {
  return { ...DEFAULT_REFINE, ...overrides };
}

describe('receiptLine', () => {
  it('says nothing is hidden when only the target is set', () => {
    // The whole point of the target: it ranks, it never hides.
    expect(receiptLine(state({ target: 165 }))).toBe(
      'Ranking by title fit, then comp vs. your $165k target. Nothing hidden.',
    );
  });

  it('names the floor as the thing doing the hiding', () => {
    expect(receiptLine(state({ target: 165, floorOn: true, floor: 130 }))).toBe(
      'Ranking by title fit, then comp vs. your $165k target. Hiding anything under $130k.',
    );
  });

  it('mentions unlisted roles being pushed down without claiming they are hidden', () => {
    expect(receiptLine(state({ target: 170, unlisted: 'lower' }))).toBe(
      'Ranking by title fit, then comp vs. your $170k target, with unlisted-pay roles pushed down. Nothing hidden.',
    );
  });

  it('reports hiding when unlisted pay is set to hide', () => {
    expect(receiptLine(state({ target: 150, unlisted: 'hide' }))).toBe(
      'Ranking by title fit, then comp vs. your $150k target. Hiding roles that post no pay.',
    );
  });

  it('prefers the floor wording when both the floor and hide are on', () => {
    // Both hide things; the floor is the more specific claim, so it wins
    // rather than the line contradicting itself.
    expect(receiptLine(state({ target: 200, floorOn: true, floor: 180, unlisted: 'hide' }))).toBe(
      'Ranking by title fit, then comp vs. your $200k target. Hiding anything under $180k.',
    );
  });

  it('tracks the target as it moves', () => {
    expect(receiptLine(state({ target: 100 }))).toContain('$100k target');
    expect(receiptLine(state({ target: 260 }))).toContain('$260k target');
  });
});

describe('targetNote', () => {
  it.each([
    [40, 'Comfortable'],
    [20, 'Comfortable'],
    [19, 'Tight, but real'],
    [6, 'Tight, but real'],
    [5, 'Almost nothing'],
    [0, 'Almost nothing'],
  ])('at %i matches reads as "%s"', (atTarget, expected) => {
    expect(targetNote(atTarget)).toContain(expected);
  });

  it('never tells the user their target is wrong', () => {
    // A target almost nothing clears is a legitimate thing to want; the copy
    // points at the unlisted roles rather than scolding.
    expect(targetNote(0)).toContain('worth a look');
  });
});

describe('healthLine', () => {
  it.each([
    [200, 'Broad'],
    [121, 'Broad'],
    [120, 'A focused, healthy list'],
    [31, 'A focused, healthy list'],
    [30, 'Very tight'],
    [0, 'Very tight'],
  ])('at %i matches reads as "%s"', (total, expected) => {
    expect(healthLine(total)).toContain(expected);
  });
});

describe('barPercent', () => {
  it('fills proportionally and caps at 100', () => {
    expect(barPercent(0)).toBe(0);
    expect(barPercent(120)).toBe(50);
    expect(barPercent(240)).toBe(100);
    expect(barPercent(5000)).toBe(100);
  });
});

describe('clampFloor', () => {
  it('keeps a hand-typed floor inside the allowed range', () => {
    // The input is native, so min/max are hints the user can type past.
    expect(clampFloor(130)).toBe(130);
    expect(clampFloor(-50)).toBe(0);
    expect(clampFloor(99999)).toBe(400);
    expect(clampFloor(Number.NaN)).toBe(0);
  });
});

describe('unlistedShareLabel', () => {
  it('states the real share of the index', () => {
    // Measured on live data: 65,285 of 104,542 post no pay — more than 6 in
    // 10, not the prototype's "about 4 in 10".
    expect(unlistedShareLabel(65_285, 104_542)).toBe('About 6 in 10 of the index. Your call.');
  });

  it('says nothing when there is nothing to describe', () => {
    expect(unlistedShareLabel(0, 100)).toBeNull();
    expect(unlistedShareLabel(10, 0)).toBeNull();
  });
});
