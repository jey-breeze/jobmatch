import { describe, it, expect } from 'vitest';
import { limitFor, periodKey, remaining, resetsOn } from '../limits';

describe('periodKey', () => {
  it('buckets by the user month, not UTC, across a boundary', () => {
    // 02:00 UTC on Mar 1 is still Feb 28 in Los Angeles (UTC-8).
    const instant = new Date('2026-03-01T02:00:00Z');
    expect(periodKey('month', instant, 'America/Los_Angeles')).toBe('2026-02');
    expect(periodKey('month', instant, 'UTC')).toBe('2026-03');
  });

  it('rolls forward for an eastern zone that has crossed midnight', () => {
    // 23:00 UTC on Feb 28 is already Mar 1 in Tokyo (UTC+9).
    const instant = new Date('2026-02-28T23:00:00Z');
    expect(periodKey('month', instant, 'Asia/Tokyo')).toBe('2026-03');
  });

  it('is the literal "lifetime" for a lifetime period regardless of time or zone', () => {
    expect(periodKey('lifetime', new Date('2026-03-01T02:00:00Z'), 'America/Los_Angeles')).toBe(
      'lifetime',
    );
  });
});

describe('remaining', () => {
  it('subtracts used from a finite limit', () => {
    expect(remaining(20, 5)).toBe(15);
  });

  it('never goes below zero', () => {
    expect(remaining(20, 25)).toBe(0);
  });

  it('short-circuits an unmetered (Infinity) limit', () => {
    expect(remaining(Infinity, 100)).toBe(Infinity);
  });
});

describe('resetsOn', () => {
  it('is the first day of the next month for a monthly limit', () => {
    expect(resetsOn('month', '2026-02')).toBe('2026-03-01');
  });

  it('rolls the year over in December', () => {
    expect(resetsOn('month', '2026-12')).toBe('2027-01-01');
  });

  it('is null for a lifetime limit', () => {
    expect(resetsOn('lifetime', 'lifetime')).toBeNull();
  });
});

describe('limitFor', () => {
  it('returns the beta plan limits', () => {
    expect(limitFor('coach_sessions')).toEqual({ period: 'month', limit: 20 });
    expect(limitFor('coach_drill')).toEqual({ period: 'lifetime', limit: 1 });
    expect(limitFor('tailored_pairs').limit).toBe(Infinity);
  });
});
