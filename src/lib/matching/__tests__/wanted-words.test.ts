import { describe, expect, it } from 'vitest';
import { tokenBonusFor, DEFAULT_WEIGHTS } from '../heuristic';
import { computeMatch } from '../score';
import { wantedTitleWords } from '../features';
import type { IngestedJob, MatchProfile, Profile, ScoringState } from '@/lib/types';

describe('tokenBonusFor with protected tokens', () => {
  const protectedTokens = new Set(['title:operations']);

  it('ignores a negative affinity on a protected token', () => {
    expect(tokenBonusFor(['title:operations'], { 'title:operations': -0.4 }, protectedTokens)).toBe(0);
  });

  it('keeps a positive affinity on a protected token', () => {
    expect(tokenBonusFor(['title:operations'], { 'title:operations': 0.4 }, protectedTokens)).toBeGreaterThan(0);
  });

  it('still counts negatives on everything else', () => {
    expect(tokenBonusFor(['title:people'], { 'title:people': -0.4 }, protectedTokens)).toBeLessThan(0);
  });

  it('behaves as before with no protected tokens', () => {
    expect(tokenBonusFor(['title:operations'], { 'title:operations': -0.4 })).toBeLessThan(0);
  });
});

function profile(targets: string[]): MatchProfile {
  const p: Profile = {
    id: 'user-1',
    email: 'a@b.c',
    full_name: null,
    target_titles: targets,
    seniority: ['mid'],
    industries: [],
    locations: [],
    remote_modes: ['remote'],
    min_salary: 60_000,
    salary_currency: 'USD',
    company_sizes: [],
    dealbreakers: [],
    onboarding_completed_at: '2026-01-01T00:00:00Z',
  };
  return { profile: p, resume: null };
}

const plainOps: IngestedJob = {
  source_type: 'greenhouse',
  source_name: 'Greenhouse',
  external_id: '1',
  title: 'Operations Coordinator',
  company: 'Acme',
  location: 'Remote',
  remote_mode: 'remote',
  salary_min: 65_000,
  salary_max: 75_000,
  salary_currency: 'USD',
  description: 'Coordinate day-to-day operations.',
  url: 'https://example.com/1',
  posted_at: new Date().toISOString(),
};

// What several denies of "X Operations Coordinator" jobs left behind.
const afterDenies: ScoringState = {
  weights: { ...DEFAULT_WEIGHTS },
  token_affinities: { 'title:operations': -0.4, 'title:coordinator': -0.4, 'title:people': -0.15 },
  decision_count: 15,
};
const fresh: ScoringState = { ...afterDenies, token_affinities: {} };

describe('computeMatch and past denies', () => {
  it('does not hold the words of your own target title against a job', () => {
    const mine = profile(['Operations Coordinator']);
    expect(computeMatch(plainOps, mine, afterDenies).score).toBe(computeMatch(plainOps, mine, fresh).score);
  });

  it('still lowers those words for someone who did not ask for them', () => {
    const other = profile(['Data Analyst']);
    expect(computeMatch(plainOps, other, afterDenies).score).toBeLessThan(computeMatch(plainOps, other, fresh).score);
  });

  it('builds wanted words from every target title', () => {
    expect(wantedTitleWords(['Operations Coordinator', 'Real Estate Associate'])).toEqual(
      new Set(['title:operations', 'title:coordinator', 'title:real', 'title:estate', 'title:associate']),
    );
  });
});
