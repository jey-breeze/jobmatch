import { describe, expect, it } from 'vitest';
import { linkedPage } from '../linked';

const groups = Array.from({ length: 30 }, (_, i) => ({
  job_id: `job-${i}`,
  variantJobIds: i === 20 ? ['job-variant'] : [],
}));

describe('linkedPage', () => {
  it('opens a linked role on the page that holds it', () => {
    expect(linkedPage(groups, 'job-0', 1, false, 12)).toEqual({ page: 1, openId: 'job-0' });
    expect(linkedPage(groups, 'job-13', 1, false, 12)).toEqual({ page: 2, openId: 'job-13' });
    expect(linkedPage(groups, 'job-29', 1, false, 12)).toEqual({ page: 3, openId: 'job-29' });
  });

  it("opens the card a role was folded into", () => {
    expect(linkedPage(groups, 'job-variant', 1, false, 12)).toEqual({ page: 2, openId: 'job-20' });
  });

  it('keeps an explicit page, and clamps it', () => {
    expect(linkedPage(groups, 'job-29', 1, true, 12)).toEqual({ page: 1, openId: 'job-29' });
    expect(linkedPage(groups, null, 9, true, 12)).toEqual({ page: 3, openId: null });
  });

  it('falls back to the requested page when the role is not in this tab', () => {
    expect(linkedPage(groups, 'elsewhere', 2, false, 12)).toEqual({ page: 2, openId: 'elsewhere' });
    expect(linkedPage([], 'elsewhere', 1, false, 12)).toEqual({ page: 1, openId: 'elsewhere' });
  });
});
