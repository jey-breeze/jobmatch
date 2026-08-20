import { describe, expect, it } from 'vitest';
import { isValidTimeZone, localDate } from '../timezone';

describe('isValidTimeZone', () => {
  it('accepts real IANA zones and rejects junk', () => {
    expect(isValidTimeZone('America/Los_Angeles')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });
});

describe('localDate', () => {
  it('returns the calendar date as seen in the given timezone', () => {
    // 2026-08-20 03:00 UTC is still Aug 19 in US Pacific (UTC-7) — the exact
    // late-night case where a UTC "today" would be a day ahead of the user.
    const instant = new Date('2026-08-20T03:00:00Z');
    expect(localDate(instant, 'America/Los_Angeles')).toBe('2026-08-19');
    expect(localDate(instant, 'UTC')).toBe('2026-08-20');
    // Ahead of UTC: Tokyo is already Aug 20 midday.
    expect(localDate(instant, 'Asia/Tokyo')).toBe('2026-08-20');
  });

  it('formats as YYYY-MM-DD', () => {
    expect(localDate(new Date('2026-01-05T12:00:00Z'), 'UTC')).toBe('2026-01-05');
  });
});
