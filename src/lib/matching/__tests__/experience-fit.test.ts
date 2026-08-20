import { describe, expect, it } from 'vitest';
import { detectDealbreakers, experienceFit } from '../features';
import type { MatchProfile } from '@/lib/types';

describe('experienceFit', () => {
  it('is neutral when either side is unknown', () => {
    // Most postings state no bar. A missing number must never look like a bad
    // one — that would bury every job that simply didn't say.
    expect(experienceFit(null, 8)).toBe(0.5);
    expect(experienceFit(5, null)).toBe(0.5);
    expect(experienceFit(null, null)).toBe(0.5);
    expect(experienceFit(undefined, undefined)).toBe(0.5);
  });

  it('is a full match when the candidate meets the bar exactly', () => {
    expect(experienceFit(5, 5)).toBe(1);
  });

  it('tapers only gently when the candidate is over the bar', () => {
    // More experience than asked is a mild signal the role may be junior — it
    // is never a reason to bury the job.
    expect(experienceFit(5, 10)).toBeCloseTo(0.9, 2);
    expect(experienceFit(2, 10)).toBe(0.7); // floored
    expect(experienceFit(1, 20)).toBe(0.7);
  });

  it('stays generous when the candidate is slightly short', () => {
    // A year or two under the stated bar is routinely fine, and those jobs are
    // worth surfacing rather than hiding.
    expect(experienceFit(5, 4)).toBe(0.8);
    expect(experienceFit(5, 3)).toBe(0.65);
  });

  it('drops off when the candidate is far short', () => {
    expect(experienceFit(10, 2)).toBeLessThan(0.3);
    expect(experienceFit(15, 1)).toBeLessThan(0.15);
  });

  it('never returns a value outside [0, 1]', () => {
    for (const [req, cand] of [[1, 100], [100, 1], [0, 5], [3, 3]]) {
      const v = experienceFit(req, cand);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

function profileWith(dealbreakers: string[]): MatchProfile['profile'] {
  return {
    id: 'u',
    email: null,
    full_name: null,
    target_titles: [],
    seniority: [],
    industries: [],
    locations: [],
    remote_modes: [],
    min_salary: null,
    salary_currency: 'USD',
    company_sizes: [],
    dealbreakers: dealbreakers as MatchProfile['profile']['dealbreakers'],
    onboarding_completed_at: null,
  };
}

describe('detectDealbreakers with stored flags', () => {
  const base = {
    title: 'Engineer',
    company: 'Acme',
    location: 'Remote',
    remote_mode: null,
    salary_min: null,
    salary_max: null,
    description: 'A perfectly ordinary description with no red flags.',
    source_type: 'greenhouse' as const,
    posted_at: null,
  };

  it('uses the stored flags instead of re-reading the description', () => {
    // The description says nothing alarming; the stored flags are the source of
    // truth, so the score agrees with what search and the detail pane show.
    const hits = detectDealbreakers(
      { ...base, dealbreaker_flags: ['on_call', 'travel'] },
      profileWith(['on_call']),
    );
    expect(hits).toEqual(['on_call']);
  });

  it('reports only the deal-breakers the user actually declared', () => {
    const hits = detectDealbreakers(
      { ...base, dealbreaker_flags: ['on_call', 'travel', 'security_clearance'] },
      profileWith(['travel']),
    );
    expect(hits).toEqual(['travel']);
  });

  it('still catches onsite from remote_mode even when flags omit it', () => {
    const hits = detectDealbreakers(
      { ...base, remote_mode: 'onsite', dealbreaker_flags: [] },
      profileWith(['onsite_required']),
    );
    expect(hits).toEqual(['onsite_required']);
  });

  it('falls back to reading the text when the row has no flags yet', () => {
    // Rows not yet backfilled, and jobs scored before insert, must still score.
    const hits = detectDealbreakers(
      { ...base, description: 'Requires an on-call rotation every third week.' },
      profileWith(['on_call']),
    );
    expect(hits).toEqual(['on_call']);
  });

  it('returns nothing when the user declared no deal-breakers', () => {
    const hits = detectDealbreakers(
      { ...base, dealbreaker_flags: ['on_call', 'travel'] },
      profileWith([]),
    );
    expect(hits).toEqual([]);
  });
});
