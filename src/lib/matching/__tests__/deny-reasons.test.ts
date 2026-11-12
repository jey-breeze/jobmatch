import { describe, expect, it } from 'vitest';
import { applyDecision, DENY_REASON_SCOPE, wantedTitleWords } from '../learning';
import { DEFAULT_WEIGHTS } from '../heuristic';
import { extractFeatures, learningTokens } from '../features';
import {
  DENY_REASONS,
  FEATURE_NAMES,
  type IngestedJob,
  type MatchProfile,
  type Profile,
  type ScoringState,
} from '@/lib/types';

function freshState(): ScoringState {
  return { weights: { ...DEFAULT_WEIGHTS }, token_affinities: {}, decision_count: 0 };
}

const profile: Profile = {
  id: 'user-1',
  email: 'a@b.c',
  full_name: null,
  target_titles: ['Operations Coordinator'],
  seniority: ['mid'],
  industries: [],
  locations: [],
  remote_modes: ['remote', 'hybrid'],
  min_salary: 60_000,
  salary_currency: 'USD',
  company_sizes: [],
  dealbreakers: [],
  onboarding_completed_at: '2026-01-01T00:00:00Z',
};
const matchProfile: MatchProfile = { profile, resume: null };

const peopleOps: IngestedJob = {
  source_type: 'greenhouse',
  source_name: 'Greenhouse',
  external_id: '1',
  title: 'People Operations Coordinator',
  company: 'Acme',
  location: 'Remote',
  remote_mode: 'remote',
  salary_min: 65_000,
  salary_max: 75_000,
  salary_currency: 'USD',
  description: 'Coordinate onboarding and HR operations.',
  url: 'https://example.com/1',
  posted_at: new Date().toISOString(),
};

const features = extractFeatures(peopleOps, matchProfile);
const tokens = learningTokens(peopleOps);
const wanted = wantedTitleWords(profile.target_titles);

describe('wantedTitleWords', () => {
  it('makes title tokens from the target titles', () => {
    expect(wanted).toEqual(new Set(['title:operations', 'title:coordinator']));
  });
});

describe('applyDecision with deny reasons', () => {
  it('without a reason, teaches from every feature and token, as before', () => {
    const next = applyDecision(freshState(), features, tokens, 'deny');
    expect(next.token_affinities['title:people']).toBeLessThan(0);
    expect(next.token_affinities['company:acme']).toBeLessThan(0);
  });

  it('never lowers the title words the user asked for', () => {
    const next = applyDecision(freshState(), features, tokens, 'deny', { wantedTitleWords: wanted });
    expect(next.token_affinities['title:people']).toBeLessThan(0);
    expect(next.token_affinities['title:operations']).toBeUndefined();
    expect(next.token_affinities['title:coordinator']).toBeUndefined();
  });

  it('still raises wanted title words when the user applies', () => {
    const next = applyDecision(freshState(), features, tokens, 'applied', { wantedTitleWords: wanted });
    expect(next.token_affinities['title:operations']).toBeGreaterThan(0);
  });

  it('"Not the work I want" teaches the title, not the company or the pay', () => {
    const state = freshState();
    const next = applyDecision(state, features, tokens, 'deny', {
      reasons: ['wrong_field'],
      wantedTitleWords: wanted,
    });
    expect(next.token_affinities['title:people']).toBeLessThan(0);
    expect(next.token_affinities['company:acme']).toBeUndefined();
    expect(next.weights.salary_match).toBe(state.weights.salary_match);
    expect(next.weights.location_match).toBe(state.weights.location_match);
  });

  it('"Pay too low" moves only the salary weight', () => {
    const state = freshState();
    const next = applyDecision(state, features, tokens, 'deny', { reasons: ['comp_too_low'] });
    expect(next.token_affinities).toEqual({});
    for (const name of FEATURE_NAMES) {
      if (name !== 'salary_match') expect(next.weights[name]).toBe(state.weights[name]);
    }
  });

  it('"Not this company" lowers the company and nothing else', () => {
    const state = freshState();
    const next = applyDecision(state, features, tokens, 'deny', { reasons: ['wrong_company'] });
    expect(Object.keys(next.token_affinities)).toEqual(['company:acme']);
    expect(next.token_affinities['company:acme']).toBeLessThan(0);
    expect(next.weights).toEqual(state.weights);
  });

  it('several reasons teach the union of what each names', () => {
    const next = applyDecision(freshState(), features, tokens, 'deny', {
      reasons: ['wrong_company', 'wrong_location'],
    });
    expect(next.token_affinities['company:acme']).toBeLessThan(0);
    expect(next.token_affinities['remote:remote']).toBeLessThan(0);
    expect(next.token_affinities['title:people']).toBeUndefined();
  });

  it('ignores reasons on a save or apply', () => {
    const plain = applyDecision(freshState(), features, tokens, 'save');
    const withReasons = applyDecision(freshState(), features, tokens, 'save', { reasons: ['comp_too_low'] });
    expect(withReasons).toEqual(plain);
  });

  it('counts the decision whatever the reasons', () => {
    expect(applyDecision(freshState(), features, tokens, 'deny', { reasons: ['too_senior'] }).decision_count).toBe(1);
  });

  it('gives every deny reason a scope over real features and token facets', () => {
    for (const reason of DENY_REASONS) {
      const scope = DENY_REASON_SCOPE[reason];
      expect(scope.features.length + scope.tokens.length).toBeGreaterThan(0);
      for (const f of scope.features) expect(FEATURE_NAMES).toContain(f);
      for (const t of scope.tokens) expect(t).toMatch(/^[a-z]+:$/);
    }
  });
});
