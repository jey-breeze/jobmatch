import { describe, expect, it, vi, afterEach } from 'vitest';
import { formatAge, formatSalary } from '../format';

const DAY = 86_400_000;

describe('formatAge', () => {
  afterEach(() => vi.useRealTimers());

  function at(daysAgo: number): string {
    return new Date(Date.now() - daysAgo * DAY).toISOString();
  }

  it('returns "Date unknown" for null or unparseable input rather than inventing a date', () => {
    expect(formatAge(null)).toBe('Date unknown');
    expect(formatAge('not-a-date')).toBe('Date unknown');
    expect(formatAge('')).toBe('Date unknown');
  });

  it('handles the recent buckets', () => {
    expect(formatAge(at(0))).toBe('Today');
    expect(formatAge(at(1))).toBe('Yesterday');
    expect(formatAge(at(3))).toBe('3 days ago');
    expect(formatAge(at(6))).toBe('6 days ago');
  });

  it('rolls into weeks, months, and years and singularizes correctly', () => {
    expect(formatAge(at(7))).toBe('1 week ago');
    expect(formatAge(at(20))).toBe('2 weeks ago');
    expect(formatAge(at(30))).toBe('1 month ago');
    expect(formatAge(at(90))).toBe('3 months ago');
    expect(formatAge(at(365))).toBe('1 year ago');
    expect(formatAge(at(800))).toBe('2 years ago');
  });

  it('treats a future timestamp as Today rather than a negative age', () => {
    expect(formatAge(new Date(Date.now() + 5 * DAY).toISOString())).toBe('Today');
  });
});

describe('formatSalary with a stated period', () => {
  it('shows an hourly job at its posted rate, not the annualized figure', () => {
    // Stored annualized ($18/hr x 2080). Showing "$37,440" would put a number
    // in front of the candidate that no employer wrote.
    expect(formatSalary(37440, 58240, 'USD', 'hour')).toBe('$18.00 – $28.00/hr');
  });

  it('shows an annual job unchanged', () => {
    expect(formatSalary(120000, 135000, 'USD', 'year')).toBe('$120,000 – $135,000');
  });

  it('defaults to annual when no period is given', () => {
    expect(formatSalary(120000, 135000, 'USD')).toBe('$120,000 – $135,000');
  });

  it('still reports nothing when there is no pay', () => {
    expect(formatSalary(null, null, 'USD', 'hour')).toBe('Not listed');
  });
});
