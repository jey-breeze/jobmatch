import { describe, expect, it } from 'vitest';
import { DEFAULT_RETENTION_DAYS, retentionCutoff } from '../runner';

describe('retentionCutoff', () => {
  it('looks back the retention window from now', () => {
    expect(retentionCutoff(new Date('2026-08-21T12:00:00Z'), 90)).toBe('2026-05-23T12:00:00.000Z');
  });

  it('defaults to 90 days', () => {
    expect(DEFAULT_RETENTION_DAYS).toBe(90);
    expect(retentionCutoff(new Date('2026-08-21T12:00:00Z'))).toBe(
      retentionCutoff(new Date('2026-08-21T12:00:00Z'), 90),
    );
  });

  it('crosses month and year boundaries correctly', () => {
    expect(retentionCutoff(new Date('2026-01-15T00:00:00Z'), 30)).toBe('2025-12-16T00:00:00.000Z');
  });

  it('handles a leap day without drifting', () => {
    expect(retentionCutoff(new Date('2028-03-01T00:00:00Z'), 1)).toBe('2028-02-29T00:00:00.000Z');
  });
});
