import { describe, expect, it } from 'vitest';
import {
  classifyCompany,
  matchesBlockList,
  normalizeCompanyName,
  suspicionSignals,
  type BlockListEntry,
} from '../agency-gate';

const BLOCK: BlockListEntry[] = [
  { name_normalized: 'roberthalf', ats_slug: null, domain: null },
  { name_normalized: 'teksystems', ats_slug: 'teksystems', domain: 'teksystems.com' },
];

describe('normalizeCompanyName', () => {
  it('lowercases and strips non-alphanumerics', () => {
    expect(normalizeCompanyName('Robert Half')).toBe('roberthalf');
    expect(normalizeCompanyName('TEK-systems, Inc.')).toBe('teksystemsinc');
    expect(normalizeCompanyName(null)).toBe('');
  });
});

describe('matchesBlockList', () => {
  it('matches by normalized name regardless of spacing/case', () => {
    expect(matchesBlockList({ name: 'ROBERT  half' }, BLOCK)).toEqual({
      blocked: true,
      matchedOn: 'name',
    });
  });

  it('matches by ATS slug even when the name differs (agency rebrands)', () => {
    expect(
      matchesBlockList({ name: 'Some New Brand', ats_slug: 'teksystems' }, BLOCK).blocked,
    ).toBe(true);
  });

  it('matches by domain', () => {
    expect(
      matchesBlockList({ name: 'Whatever', domain: 'teksystems.com' }, BLOCK).matchedOn,
    ).toBe('domain');
  });

  it('does not match an unrelated company', () => {
    expect(matchesBlockList({ name: 'Stripe', ats_slug: 'stripe' }, BLOCK).blocked).toBe(false);
  });
});

describe('suspicionSignals', () => {
  it('flags recruiter keywords in the name', () => {
    expect(suspicionSignals({ name: 'Acme Staffing Solutions' }).suspicious).toBe(true);
    expect(suspicionSignals({ name: 'Bright Talent Partners' }).suspicious).toBe(true);
  });

  it('flags recruiter keywords in the description text', () => {
    const r = suspicionSignals({ name: 'Vague Co', text: 'We place candidates with our client.' });
    expect(r.suspicious).toBe(true);
    expect(r.reasons).toContain('recruiter-keyword');
  });

  it('flags high volume ONLY when spanning many unrelated functions', () => {
    // High volume but coherent (few categories) — a big legit employer, not suspicious.
    expect(
      suspicionSignals({ name: 'BigCo', openRoleCount: 500, categoryCount: 2 }).suspicious,
    ).toBe(false);
    // High volume AND incoherent — the agency tell.
    expect(
      suspicionSignals({ name: 'BigCo', openRoleCount: 500, categoryCount: 9 }).suspicious,
    ).toBe(true);
  });

  it('does not flag a normal coherent company', () => {
    expect(
      suspicionSignals({ name: 'Stripe', openRoleCount: 80, categoryCount: 3, text: 'Payments infrastructure.' })
        .suspicious,
    ).toBe(false);
  });
});

describe('classifyCompany', () => {
  it('blocks a block-listed agency (never ingested)', () => {
    expect(classifyCompany({ name: 'Robert Half' }, BLOCK).status).toBe('blocked');
  });

  it('queues a suspicious company for review', () => {
    const c = classifyCompany({ name: 'Elite Recruiting Group' }, BLOCK);
    expect(c.status).toBe('pending');
    expect(c.reasons).toContain('recruiter-keyword');
  });

  it('block list wins over suspicion signals', () => {
    // On the block list AND has a recruiter keyword — must be blocked, not pending.
    const withSlug: BlockListEntry[] = [{ name_normalized: 'x', ats_slug: 'agency', domain: null }];
    expect(
      classifyCompany({ name: 'Agency Staffing', ats_slug: 'agency' }, withSlug).status,
    ).toBe('blocked');
  });

  it('allows the normal long tail by default (day-one auto-allow)', () => {
    expect(classifyCompany({ name: 'Stripe', openRoleCount: 60, categoryCount: 3 }, BLOCK).status).toBe(
      'allowed',
    );
  });
});
