import { describe, expect, it } from 'vitest';
import { parseSalaryInput } from '../normalize';

describe('parseSalaryInput', () => {
  it('reads a typed range, with or without a currency mark', () => {
    expect(parseSalaryInput('$120k – $150k')).toMatchObject({ min: 120000, max: 150000, currency: 'USD', period: 'year' });
    expect(parseSalaryInput('120,000 - 150,000')).toMatchObject({ min: 120000, max: 150000, currency: 'USD' });
  });

  it('reads what the feed shows, so an edit can start from it', () => {
    expect(parseSalaryInput('$120,000 – $150,000')).toMatchObject({ min: 120000, max: 150000 });
    expect(parseSalaryInput('$40.00 – $50.00/hr')).toMatchObject({ period: 'hour', min: 40 * 2080, max: 50 * 2080 });
  });

  it('reads a single figure as both ends', () => {
    expect(parseSalaryInput('$95,000')).toEqual({ min: 95000, max: 95000, currency: 'USD', period: 'year' });
    expect(parseSalaryInput('95k')).toMatchObject({ min: 95000, max: 95000 });
    expect(parseSalaryInput('$40/hr')).toMatchObject({ min: 40 * 2080, period: 'hour' });
  });

  it('is null for nothing, or nothing plausible', () => {
    expect(parseSalaryInput('')).toBeNull();
    expect(parseSalaryInput('competitive')).toBeNull();
    expect(parseSalaryInput('$5')).toBeNull();
  });
});
