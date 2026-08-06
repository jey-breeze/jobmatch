import { describe, expect, it } from 'vitest';
import { applyDecision, DECISION_SIGNALS } from '../learning';
import { DEFAULT_WEIGHTS, dealbreakerPenalty, scoreWithWeights } from '../heuristic';
import { computeMatch, learnedBlend } from '../score';
import { extractFeatures, learningTokens } from '../features';
import { FEATURE_NAMES, type IngestedJob, type MatchProfile, type Profile, type ScoringState } from '@/lib/types';

function freshState(): ScoringState {
  return { weights: { ...DEFAULT_WEIGHTS }, token_affinities: {}, decision_count: 0 };
}

const profile: Profile = {
  id: 'user-1',
  email: 'a@b.c',
  full_name: null,
  target_titles: ['Software Engineer'],
  seniority: ['senior', 'staff'],
  industries: [],
  locations: [],
  remote_modes: ['remote', 'hybrid'],
  min_salary: 150_000,
  salary_currency: 'USD',
  company_sizes: [],
  dealbreakers: [],
  onboarding_completed_at: '2026-01-01T00:00:00Z',
};

const matchProfile: MatchProfile = { profile, resume: null };

function job(overrides: Partial<IngestedJob> = {}): IngestedJob {
  return {
    source_type: 'remotive',
    source_name: 'Remotive',
    external_id: '1',
    title: 'Senior Software Engineer',
    company: 'Acme',
    location: 'Remote',
    remote_mode: 'remote',
    salary_min: 170_000,
    salary_max: 200_000,
    salary_currency: 'USD',
    description: 'Backend work in TypeScript.',
    url: 'https://example.com/1',
    posted_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('learnedBlend', () => {
  it('is zero before any decisions and saturates below 1', () => {
    expect(learnedBlend(0)).toBe(0);
    expect(learnedBlend(1000)).toBeLessThan(0.8);
  });

  it('rises fast enough for early decisions to matter', () => {
    expect(learnedBlend(1)).toBeGreaterThan(0.1);
    expect(learnedBlend(5)).toBeGreaterThan(0.3);
  });

  it('increases monotonically', () => {
    const values = [0, 1, 2, 5, 10, 25, 50].map(learnedBlend);
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeGreaterThanOrEqual(values[i - 1]);
    }
  });
});

describe('applyDecision', () => {
  const features = extractFeatures(job(), matchProfile);
  const tokens = learningTokens(job());

  it('increments the decision count', () => {
    expect(applyDecision(freshState(), features, tokens, 'approve').decision_count).toBe(1);
  });

  it('weights `applied` more heavily than `approve`, and `approve` more than `save`', () => {
    expect(DECISION_SIGNALS.applied.rate).toBeGreaterThan(DECISION_SIGNALS.approve.rate);
    expect(DECISION_SIGNALS.approve.rate).toBeGreaterThan(DECISION_SIGNALS.save.rate);
    expect(DECISION_SIGNALS.applied.target).toBeGreaterThan(DECISION_SIGNALS.approve.target);
  });

  it('moves token affinity further on `applied` than on `approve`', () => {
    const applied = applyDecision(freshState(), features, tokens, 'applied');
    const approved = applyDecision(freshState(), features, tokens, 'approve');
    expect(applied.token_affinities['company:acme']).toBeGreaterThan(
      approved.token_affinities['company:acme'],
    );
  });

  it('pushes token affinity negative on a deny', () => {
    const denied = applyDecision(freshState(), features, tokens, 'deny');
    expect(denied.token_affinities['company:acme']).toBeLessThan(0);
  });

  it('keeps weights inside their bounds under repeated same-direction updates', () => {
    let state = freshState();
    for (let i = 0; i < 200; i++) {
      state = applyDecision(state, features, tokens, 'applied');
    }
    for (const name of FEATURE_NAMES) {
      expect(state.weights[name], name).toBeGreaterThanOrEqual(0.05);
      expect(state.weights[name], name).toBeLessThanOrEqual(8);
    }
    for (const value of Object.values(state.token_affinities)) {
      expect(Math.abs(value)).toBeLessThanOrEqual(0.5);
    }
  });

  it('is pure — it does not mutate the state it is given', () => {
    const state = freshState();
    const before = JSON.stringify(state);
    applyDecision(state, features, tokens, 'applied');
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe('decisions visibly nudge future scores', () => {
  it('raises the score of jobs similar to ones the user applied to', () => {
    const target = job({ title: 'Senior Software Engineer', company: 'Acme' });

    const before = computeMatch(target, matchProfile, freshState()).score;

    // The user applies to five similar roles.
    let state = freshState();
    for (let i = 0; i < 5; i++) {
      const applied = job({ company: 'Acme', external_id: String(i) });
      state = applyDecision(
        state,
        extractFeatures(applied, matchProfile),
        learningTokens(applied),
        'applied',
      );
    }

    const after = computeMatch(target, matchProfile, state).score;
    expect(after).toBeGreaterThan(before);
    expect(after - before).toBeGreaterThanOrEqual(3);
  });

  it('lowers scores for the kind of job the user keeps denying', () => {
    const disliked = job({
      title: 'Senior Software Engineer',
      company: 'Contoso',
      remote_mode: 'onsite',
      location: 'Des Moines, IA',
    });

    const before = computeMatch(disliked, matchProfile, freshState()).score;

    let state = freshState();
    for (let i = 0; i < 5; i++) {
      state = applyDecision(
        state,
        extractFeatures(disliked, matchProfile),
        learningTokens(disliked),
        'deny',
      );
    }

    const after = computeMatch(disliked, matchProfile, state).score;
    expect(after).toBeLessThan(before);
  });

  it('reports scored_by as learned once enough decisions have accumulated', () => {
    let state = freshState();
    const j = job();
    for (let i = 0; i < 5; i++) {
      state = applyDecision(
        state,
        extractFeatures(j, matchProfile),
        learningTokens(j),
        'approve',
      );
    }
    expect(computeMatch(j, matchProfile, state).scored_by).toBe('learned');
    expect(computeMatch(j, matchProfile, freshState()).scored_by).toBe('heuristic');
  });
});

describe('computeMatch', () => {
  it('clamps to 0-100 and returns an integer', () => {
    const result = computeMatch(job(), matchProfile, freshState());
    expect(Number.isInteger(result.score)).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });

  it('always carries the feature vector and explanations for the UI', () => {
    const result = computeMatch(job(), matchProfile, freshState());
    expect(Object.keys(result.signals.features).sort()).toEqual([...FEATURE_NAMES].sort());
    expect(result.signals.explanations.length).toBe(FEATURE_NAMES.length);
    expect(result.reasoning.length).toBeGreaterThan(0);
  });

  it('sorts explanations by contribution so the UI can show the top drivers', () => {
    const { signals } = computeMatch(job(), matchProfile, freshState());
    const contributions = signals.explanations.map((e) => e.contribution);
    expect([...contributions].sort((a, b) => b - a)).toEqual(contributions);
  });

  it('prefers the LLM cold-start score when one is supplied', () => {
    const withLlm = computeMatch(job(), matchProfile, freshState(), {
      score: 95,
      reasoning: 'Great fit for your target title.',
    });
    const without = computeMatch(job(), matchProfile, freshState());
    expect(withLlm.score).toBe(95);
    expect(withLlm.scored_by).toBe('llm');
    expect(withLlm.reasoning).toBe('Great fit for your target title.');
    expect(withLlm.signals.llm_score).toBe(95);
    expect(without.signals.llm_score).toBeUndefined();
  });

  it('tanks the score when a declared deal-breaker is triggered', () => {
    const strict: MatchProfile = {
      profile: { ...profile, dealbreakers: ['security_clearance'] },
      resume: null,
    };
    const clean = computeMatch(job(), strict, freshState()).score;
    const flagged = computeMatch(
      job({ description: 'Requires an active TS/SCI security clearance.' }),
      strict,
      freshState(),
    );
    expect(flagged.signals.dealbreakers_hit).toEqual(['security_clearance']);
    expect(flagged.score).toBeLessThan(clean * 0.6);
  });
});

describe('heuristic scoring', () => {
  it('penalises multiplicatively as deal-breakers stack', () => {
    expect(dealbreakerPenalty([])).toBe(1);
    expect(dealbreakerPenalty(['on_call'])).toBeLessThan(1);
    expect(dealbreakerPenalty(['on_call', 'travel'])).toBeLessThan(
      dealbreakerPenalty(['on_call']),
    );
  });

  it('returns 100 for a perfect feature vector and 0 for an empty one', () => {
    const perfect = Object.fromEntries(FEATURE_NAMES.map((n) => [n, 1]));
    const zero = Object.fromEntries(FEATURE_NAMES.map((n) => [n, 0]));
    expect(scoreWithWeights(perfect as never, DEFAULT_WEIGHTS).score).toBe(100);
    expect(scoreWithWeights(zero as never, DEFAULT_WEIGHTS).score).toBe(0);
  });
});
