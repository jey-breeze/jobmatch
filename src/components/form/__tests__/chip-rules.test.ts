import { describe, expect, it } from 'vitest';
import { addChip, chipHint, removeChip } from '../chip-rules';

describe('addChip', () => {
  it('adds a trimmed value', () => {
    expect(addChip([], '  Excel  ', 15)).toEqual({ values: ['Excel'], rejected: null });
  });

  it('collapses runs of whitespace inside a value', () => {
    expect(addChip([], 'Supply   Chain', 15).values).toEqual(['Supply Chain']);
  });

  it('rejects an empty or whitespace-only value', () => {
    expect(addChip(['Excel'], '   ', 15)).toEqual({ values: ['Excel'], rejected: 'empty' });
  });

  // Two chips reading the same thing is a bug on screen even when the strings
  // differ, and the displayed spelling is the one to keep.
  it('rejects a case-insensitive duplicate and keeps the first spelling', () => {
    const result = addChip(['Excel'], 'excel', 15);
    expect(result).toEqual({ values: ['Excel'], rejected: 'duplicate' });
  });

  it('rejects once the cap is reached', () => {
    const full = Array.from({ length: 15 }, (_, i) => `Skill ${i}`);
    expect(addChip(full, 'One more', 15)).toEqual({ values: full, rejected: 'at-cap' });
  });

  it('checks the cap before the duplicate, so a full box says why it is full', () => {
    const full = Array.from({ length: 15 }, (_, i) => `Skill ${i}`);
    expect(addChip(full, 'Skill 0', 15).rejected).toBe('at-cap');
  });
});

describe('removeChip', () => {
  it('removes by index without disturbing the rest', () => {
    expect(removeChip(['a', 'b', 'c'], 1)).toEqual(['a', 'c']);
  });

  it('ignores an index that is not there', () => {
    expect(removeChip(['a'], 5)).toEqual(['a']);
  });
});

describe('chipHint', () => {
  it('carries the caller’s explanation below the cap', () => {
    expect(chipHint(10, 15, 'jobs mentioning these score higher on Skills')).toEqual({
      text: '10 of 15 · jobs mentioning these score higher on Skills',
      tone: 'muted',
    });
  });

  // The cap is the one state where the input disappears, so it has to say so.
  it('goes amber and explains the way out at the cap', () => {
    expect(chipHint(15, 15, 'anything')).toEqual({
      text: '15 of 15 — remove one to add another',
      tone: 'warn',
    });
  });
});
