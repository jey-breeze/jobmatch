import { describe, expect, it } from 'vitest';
import { candidateCountry, jobIsAbroad, titleFit } from '../features';
import { ABROAD_CEILING, computeMatch } from '../score';
import { DEFAULT_WEIGHTS } from '../heuristic';
import { EMPTY_RESUME_SIGNAL, type IngestedJob, type MatchProfile, type Profile, type ScoringState } from '@/lib/types';

describe('titleFit', () => {
  const targets = ['Program Manager', 'Consultant'];

  it('no longer gives a full title score to a job in another field', () => {
    // Every word of "Consultant" is in the title, but three of its four work
    // words say it is a legal IP role.
    expect(titleFit('Legal Consultant - Intellectual Property', targets, [])).toBeLessThan(0.7);
  });

  it('keeps a close title high', () => {
    expect(titleFit('Program Manager, Energy', targets, [])).toBeGreaterThan(0.8);
    expect(titleFit('Senior Program Manager', targets, [])).toBe(1);
  });

  it('counts past titles from the resume as known words', () => {
    expect(titleFit('Technical Program Manager', targets, ['Technical Program Manager'])).toBe(1);
  });

  it('is neutral with nothing to compare', () => {
    expect(titleFit('Anything', [], [])).toBe(0.4);
  });
});

describe('location across borders', () => {
  it("reads the candidate's country from their locations, then their resume", () => {
    expect(candidateCountry(['San Francisco, CA'], null)).toBe('United States');
    expect(candidateCountry([], 'London, United Kingdom')).toBe('United Kingdom');
    expect(candidateCountry(['Remote'], null)).toBeNull();
  });

  const profile: Profile = {
    id: 'u',
    email: 'a@b.c',
    full_name: null,
    target_titles: ['Senior Implementation Consultant'],
    seniority: ['senior'],
    industries: [],
    locations: ['San Francisco, CA'],
    remote_modes: ['remote'],
    min_salary: null,
    salary_currency: 'USD',
    company_sizes: [],
    dealbreakers: [],
    onboarding_completed_at: '2026-01-01T00:00:00Z',
  };
  const matchProfile: MatchProfile = { profile, resume: { ...EMPTY_RESUME_SIGNAL, years_experience: 9 } };
  const state: ScoringState = { weights: { ...DEFAULT_WEIGHTS }, token_affinities: {}, decision_count: 0 };
  const job = (location: string): IngestedJob => ({
    source_type: 'greenhouse',
    source_name: 'x',
    external_id: location,
    title: 'Senior Implementation Consultant',
    company: 'Rithum',
    location,
    remote_mode: 'remote',
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    description: 'Implementation work.',
    url: 'https://example.com',
    posted_at: new Date().toISOString(),
  });

  it('treats a remote job abroad as abroad, and an unclear one as not', () => {
    expect(jobIsAbroad(job('United Kingdom - Remote'), matchProfile)).toBe(true);
    expect(jobIsAbroad(job('APAC - Singapore - Remote'), matchProfile)).toBe(true);
    expect(jobIsAbroad(job('Remote - US'), matchProfile)).toBe(false);
    expect(jobIsAbroad(job('Remote'), matchProfile)).toBe(false);
  });

  it('caps a job abroad below "Good", however well the rest fits', () => {
    const home = computeMatch(job('Remote - US'), matchProfile, state);
    const abroad = computeMatch(job('United Kingdom - Remote'), matchProfile, state);
    expect(home.score).toBeGreaterThan(ABROAD_CEILING);
    expect(abroad.score).toBeLessThanOrEqual(ABROAD_CEILING);
    expect(abroad.signals.location_ceiling).toBe(ABROAD_CEILING);
    expect(home.signals.location_ceiling).toBeUndefined();
  });
});
