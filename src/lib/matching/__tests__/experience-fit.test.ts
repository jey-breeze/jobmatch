import { describe, expect, it } from 'vitest';
import { detectDealbreakers, experienceFit, scopedExperienceFit } from '../features';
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

describe('scopedExperienceFit', () => {
  // The résumé that exposed the bug: 6 career years, but split as
  // customer_success 1 / accounting 3 / supply_chain 2.
  const resume = {
    years_experience: 6,
    experience_areas: [
      { area: 'customer_success', years: 1 },
      { area: 'accounting', years: 3 },
      { area: 'supply_chain', years: 2 },
    ],
  };

  it('scores the field the posting asked about, not the career total', () => {
    // The live case: "5+ years in supply chain" against 2 supply-chain years
    // scored 0.98 unscoped (6 career years vs 5) and paid 11.5 of the job's
    // 89 points. Scoped, it is 2 of 5 — a real gap.
    const job = {
      title: 'Senior Supply Chain Specialist',
      years_experience_min: 5,
      requirements: [
        { label: '5+ years in supply chain', kind: 'credential', area: 'supply_chain', years: 5 },
      ],
    };
    expect(scopedExperienceFit(job, resume)).toBe(experienceFit(5, 2));
    expect(scopedExperienceFit(job, resume)).toBeLessThan(0.3);
  });

  it('scopes from the title when the job has never been read', () => {
    // Most jobs have no LLM read at scoring time. The title names the field.
    const job = { title: 'Senior Supply Chain Specialist', years_experience_min: 5, requirements: null };
    expect(scopedExperienceFit(job, resume)).toBe(experienceFit(5, 2));
  });

  it('counts adjacent-area years, dampened toward neutral', () => {
    // accounting years toward a finance ask: evidence, but weaker — the
    // damping pulls the value toward 0.5 rather than crediting it in full.
    const job = { title: 'Financial Analyst', years_experience_min: 3, requirements: null };
    const exact = experienceFit(3, 3); // 1.0 if the years were the asked field
    expect(scopedExperienceFit(job, resume)).toBeCloseTo(0.5 + (exact - 0.5) * 0.7, 5);
  });

  it('falls back to career years when the title is ambiguous', () => {
    // "Sales Operations" names two areas; guessing either would be wrong half
    // the time. Unscoped is the status quo, never worse.
    const job = { title: 'Sales Operations Analyst', years_experience_min: 5, requirements: null };
    expect(scopedExperienceFit(job, resume)).toBe(experienceFit(5, 6));
  });

  it('falls back to career years when the résumé has no per-area split', () => {
    const job = { title: 'Senior Supply Chain Specialist', years_experience_min: 5, requirements: null };
    expect(scopedExperienceFit(job, { years_experience: 6 })).toBe(experienceFit(5, 6));
  });

  it('is evidence of absence when the split exists and the field is not in it', () => {
    // A healthcare ask against a résumé whose split has no healthcare and no
    // adjacent area: zero years, scored as such — not unknown-neutral.
    const job = { title: 'Registered Nurse', years_experience_min: 3, requirements: null };
    expect(scopedExperienceFit(job, resume)).toBe(experienceFit(3, 0));
  });

  it('stays neutral when the posting states no bar', () => {
    const job = { title: 'Senior Supply Chain Specialist', years_experience_min: null, requirements: null };
    expect(scopedExperienceFit(job, resume)).toBe(0.5);
  });

  it('ignores malformed requirements jsonb rather than trusting it', () => {
    const job = {
      title: 'Data Analyst',
      years_experience_min: 4,
      requirements: [{ kind: 'credential', years: '5', area: 42 }, 'junk', null],
    };
    // Nothing narrowable -> title scoping -> data has no direct or adjacent
    // years in this résumé's split -> zero.
    expect(scopedExperienceFit(job, resume)).toBe(experienceFit(4, 0));
  });

  it('prefers the posting-stated scope over title inference', () => {
    // Title says supply chain, but the read ask says finance 3y. The posting
    // own words win; accounting 3y is adjacent to finance -> dampened.
    const job = {
      title: 'Senior Supply Chain Specialist',
      years_experience_min: 5,
      requirements: [{ label: '3+ years finance', kind: 'credential', area: 'finance', years: 3 }],
    };
    const exact = experienceFit(3, 3);
    expect(scopedExperienceFit(job, resume)).toBeCloseTo(0.5 + (exact - 0.5) * 0.7, 5);
  });
});
