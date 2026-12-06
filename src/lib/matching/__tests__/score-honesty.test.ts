import { describe, expect, it } from 'vitest';
import {
  COLD_START_WEIGHT_ONCE_READ,
  coldStartKey,
  computeMatch,
  explainMatch,
  reusableColdStart,
} from '../score';
import { DEFAULT_WEIGHTS } from '../heuristic';
import type { RequirementRow } from '../requirements';
import {
  EMPTY_RESUME_SIGNAL,
  type IngestedJob,
  type MatchProfile,
  type Profile,
  type ScoringState,
} from '@/lib/types';

/**
 * The Wiz case again (see requirements.test.ts): a strong title and pay match
 * whose requirements mostly aren't met. Here it gets an LLM first impression
 * of 95, the way a top-40 job does in scoreNewJobsForUser.
 */
const profile: Profile = {
  id: 'user-1',
  email: 'a@b.c',
  full_name: null,
  target_titles: ['Program Manager'],
  seniority: ['senior'],
  industries: [],
  locations: [],
  remote_modes: ['remote'],
  min_salary: 150_000,
  salary_currency: 'USD',
  company_sizes: [],
  dealbreakers: [],
  onboarding_completed_at: '2026-01-01T00:00:00Z',
};

const resume = {
  ...EMPTY_RESUME_SIGNAL,
  titles: ['Program Manager'],
  years_experience: 10,
  education_level: 'bachelors' as const,
  experience_areas: [{ area: 'program_management' as const, years: 10 }],
};

const matchProfile: MatchProfile = {
  profile,
  resume,
  resumeText:
    'program manager. led cross-functional teams and stakeholder alignment. ' +
    'ensured compliance with regulatory frameworks and standards.',
  resumeId: 'resume-1',
};

const state: ScoringState = { weights: { ...DEFAULT_WEIGHTS }, token_affinities: {}, decision_count: 0 };

const base: IngestedJob & { education_level: 'bachelors' | null; education_equivalent_ok: boolean } = {
  source_type: 'ashby',
  source_name: 'Ashby',
  external_id: 'wiz-1',
  title: 'Senior Technical Program Manager, Security',
  company: 'Wiz, Inc.',
  location: 'Remote - USA',
  remote_mode: 'remote',
  salary_min: 189_000,
  salary_max: 258_000,
  salary_currency: 'USD',
  description: 'Lead large-scale security and compliance programs.',
  url: 'https://example.com/wiz',
  posted_at: new Date().toISOString(),
  education_level: 'bachelors',
  education_equivalent_ok: true,
};

const requirements = [
  { label: 'BA/BS in Computer Science, MIS, or related IT field', kind: 'tool', area: null, years: null },
  { label: '10+ years in security', kind: 'credential', area: 'security', years: 10 },
  { label: 'Security and compliance landscape knowledge', kind: 'domain', area: 'security', years: null },
  { label: 'Technical project/program management experience', kind: 'domain', area: null, years: null },
  { label: 'Cross-functional leadership and stakeholder alignment', kind: 'domain', area: null, years: null },
  { label: 'Cloud-native SaaS environment experience', kind: 'domain', area: null, years: null },
  { label: 'CISM or CISSP certification', kind: 'tool', area: null, years: null },
  { label: 'Regulatory frameworks and compliance standards', kind: 'domain', area: null, years: null },
];

const firstImpression = {
  score: 95,
  reasoning: 'Title, seniority and skills all line up.',
  key: coldStartKey(matchProfile),
};

describe('the LLM first impression', () => {
  it('is the base score while the posting is unread', () => {
    const unread = computeMatch(base, matchProfile, state, firstImpression);
    expect(unread.score).toBe(95);
    expect(unread.reasoning).toBe(firstImpression.reasoning);
  });

  it('becomes one input once the requirements are known', () => {
    const read = { ...base, requirements };
    const withLlm = computeMatch(read, matchProfile, state, firstImpression);
    const formulaOnly = computeMatch(read, matchProfile, state);
    const expected = Math.round(
      95 * COLD_START_WEIGHT_ONCE_READ + formulaOnly.signals.heuristic_score * (1 - COLD_START_WEIGHT_ONCE_READ),
    );
    expect(withLlm.score).toBe(Math.min(expected, withLlm.signals.requirements_ceiling ?? 100));
    // It still can't lift the job past the ceiling.
    expect(withLlm.score).toBeLessThanOrEqual(withLlm.signals.requirements_ceiling ?? 100);
  });

  it('records which profile it was made for', () => {
    const scored = computeMatch(base, matchProfile, state, firstImpression);
    expect(scored.signals.llm_key).toBe(firstImpression.key);
  });
});

describe('reusing a stored first impression', () => {
  const key = coldStartKey(matchProfile);

  it('reuses it while the profile is unchanged', () => {
    expect(reusableColdStart({ llm_score: 88, llm_key: key }, key)).toEqual({ score: 88, reasoning: '', key });
  });

  it('drops it when the target titles change', () => {
    const changed = coldStartKey({ ...matchProfile, profile: { ...profile, target_titles: ['Data Analyst'] } });
    expect(changed).not.toBe(key);
    expect(reusableColdStart({ llm_score: 88, llm_key: key }, changed)).toBeNull();
  });

  it('drops it when a new resume is uploaded', () => {
    const changed = coldStartKey({ ...matchProfile, resumeId: 'resume-2' });
    expect(reusableColdStart({ llm_score: 88, llm_key: key }, changed)).toBeNull();
  });

  it('drops it when the salary floor changes', () => {
    const changed = coldStartKey({ ...matchProfile, profile: { ...profile, min_salary: 200_000 } });
    expect(changed).not.toBe(key);
  });

  it('treats rows from before the key existed as stale', () => {
    expect(reusableColdStart({ llm_score: 88 }, key)).toBeNull();
  });

  it('ignores rows with no first impression', () => {
    expect(reusableColdStart({ heuristic_score: 70 }, key)).toBeNull();
    expect(reusableColdStart(null, key)).toBeNull();
  });

  it('is stable for the same profile', () => {
    expect(coldStartKey({ ...matchProfile })).toBe(key);
  });
});

describe('the explanation under the score', () => {
  it('leads with the checklist and drops the first impression once read', () => {
    const read = computeMatch({ ...base, requirements }, matchProfile, state, firstImpression);
    expect(read.reasoning).toMatch(/^You meet \d+ of \d+ listed requirements/);
    expect(read.reasoning).not.toContain('all line up');
  });

  it('says when the requirements ceiling set the score', () => {
    const read = computeMatch({ ...base, requirements }, matchProfile, state, firstImpression);
    expect(read.signals.requirements_ceiling).toBeDefined();
    expect(read.reasoning).toContain(`caps this match at ${read.signals.requirements_ceiling}`);
  });

  const r = (status: RequirementRow['status']): RequirementRow => ({ label: status, status });
  const common = { requirementsKnown: true, firstImpression: null, formulaSummary: 'Strong on title.' };

  it('counts unclear rows separately', () => {
    const text = explainMatch({
      ...common,
      rows: [r('met'), r('unknown'), r('unmet')],
      uncapped: 50,
      ceiling: 100,
      locationCeiling: 100,
    });
    expect(text).toBe("You meet 1 of 3 listed requirements; 1 isn't clear from your resume. Strong on title.");
  });

  it('names the location cap when that is the one that bit', () => {
    const text = explainMatch({
      ...common,
      rows: [r('met'), r('met'), r('met')],
      uncapped: 90,
      ceiling: 100,
      locationCeiling: 50,
    });
    expect(text).toContain("capped at 50");
    expect(text).toContain('another country');
  });

  it('says nothing about a cap that did not change the score', () => {
    const text = explainMatch({
      ...common,
      rows: [r('met'), r('unmet'), r('unmet')],
      uncapped: 40,
      ceiling: 53,
      locationCeiling: 100,
    });
    expect(text).not.toContain('caps');
  });

  it('falls back to the formula summary when nothing is known', () => {
    const text = explainMatch({ ...common, requirementsKnown: false, rows: [], uncapped: 60, ceiling: 100, locationCeiling: 100 });
    expect(text).toBe('Strong on title.');
  });
});
