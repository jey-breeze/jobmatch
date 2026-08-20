import { describe, expect, it } from 'vitest';
import { formatInteractionDate, parseInteractionInput } from '../interactions';

describe('parseInteractionInput', () => {
  it('requires a valid date', () => {
    expect(parseInteractionInput({ note: 'chatted', occurred_on: '' }).error).toMatch(/date/i);
    expect(parseInteractionInput({ note: 'chatted', occurred_on: 'soon' }).values).toBeNull();
  });

  it('requires at least a kind or a note', () => {
    expect(parseInteractionInput({ occurred_on: '2026-08-19' }).error).toMatch(/note or/i);
  });

  it('normalizes a valid entry, trimming and nulling empties', () => {
    expect(
      parseInteractionInput({ kind: ' Call ', occurred_on: '2026-08-19', note: '' }).values,
    ).toEqual({ kind: 'Call', occurred_on: '2026-08-19', note: null });

    expect(
      parseInteractionInput({ kind: '', occurred_on: '2026-08-19', note: ' followed up ' }).values,
    ).toEqual({ kind: null, occurred_on: '2026-08-19', note: 'followed up' });
  });

  it('accepts a free-text kind, not just the presets', () => {
    expect(parseInteractionInput({ kind: 'Coffee', occurred_on: '2026-08-19' }).values?.kind).toBe(
      'Coffee',
    );
  });
});

describe('formatInteractionDate', () => {
  it('formats an ISO date in UTC (no day shift)', () => {
    expect(formatInteractionDate('2026-08-24')).toBe('Aug 24, 2026');
  });
});
