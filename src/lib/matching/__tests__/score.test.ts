import { describe, expect, it } from 'vitest';
import { computeMatch, selectLlmCandidates } from '../score';
import { DEFAULT_WEIGHTS } from '../heuristic';
import type { Job, MatchProfile, Profile, ScoringState } from '@/lib/types';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'user-1',
    email: 'a@b.c',
    full_name: null,
    target_titles: ['Staff Software Engineer'],
    seniority: ['staff'],
    industries: ['fintech'],
    locations: ['San Francisco'],
    remote_modes: ['remote'],
    min_salary: 200_000,
    salary_currency: 'USD',
    company_sizes: ['growth'],
    dealbreakers: [],
    onboarding_completed_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeMatchProfile(overrides: Partial<Profile> = {}): MatchProfile {
  return { profile: makeProfile(overrides), resume: null };
}

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: overrides.id ?? 'job-1',
    fingerprint: 'fp-1',
    source_type: 'remotive',
    source_name: 'Remotive',
    external_id: '1',
    title: 'Staff Software Engineer',
    company: 'Acme',
    location: 'Remote',
    remote_mode: 'remote',
    salary_min: 200_000,
    salary_max: 240_000,
    salary_currency: 'USD',
    description: 'Build things with TypeScript and Postgres.',
    url: 'https://example.com/1',
    posted_at: new Date('2026-08-01').toISOString(),
    first_seen_at: new Date('2026-08-01').toISOString(),
    ...overrides,
  };
}

const EMPTY_STATE: ScoringState = {
  weights: DEFAULT_WEIGHTS,
  token_affinities: {},
  decision_count: 0,
};

describe('selectLlmCandidates', () => {
  it('ranks by heuristic score and returns only the top N ids', () => {
    const matchProfile = makeMatchProfile();
    const strong = makeJob({ id: 'strong', title: 'Staff Software Engineer' });
    const weak = makeJob({
      id: 'weak',
      title: 'Retail Store Associate',
      description: 'Fold clothes and work a register.',
      remote_mode: 'onsite',
      location: 'Boise, ID',
      salary_min: 35_000,
      salary_max: 40_000,
    });

    const top = selectLlmCandidates([weak, strong], matchProfile, 1);

    expect(top).toEqual(['strong']);
  });

  it('never returns more than topN ids even with many jobs', () => {
    const matchProfile = makeMatchProfile();
    const jobs = Array.from({ length: 10 }, (_, i) => makeJob({ id: `job-${i}` }));

    expect(selectLlmCandidates(jobs, matchProfile, 3)).toHaveLength(3);
  });

  it('returns everything when there are fewer jobs than topN', () => {
    const matchProfile = makeMatchProfile();
    const jobs = [makeJob({ id: 'a' }), makeJob({ id: 'b' })];

    expect(selectLlmCandidates(jobs, matchProfile, 40)).toHaveLength(2);
  });
});

describe('computeMatch', () => {
  it('carries the cold-start model onto the result when the LLM scored it', () => {
    const result = computeMatch(makeJob(), makeMatchProfile(), EMPTY_STATE, {
      score: 90,
      reasoning: 'Great fit.',
      model: 'claude-haiku-4-5-20251001',
    });

    expect(result.model).toBe('claude-haiku-4-5-20251001');
    expect(result.scored_by).toBe('llm');
  });

  it('leaves model undefined when no cold start was used', () => {
    const result = computeMatch(makeJob(), makeMatchProfile(), EMPTY_STATE, null);

    expect(result.model).toBeUndefined();
    expect(result.scored_by).toBe('heuristic');
  });
});
