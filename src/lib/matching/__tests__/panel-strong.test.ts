import { describe, expect, it } from 'vitest';
import { extractFeatures } from '../features';
import { DEFAULT_WEIGHTS, scoreWithWeights } from '../heuristic';
import { EMPTY_RESUME_SIGNAL, type Job, type Profile } from '@/lib/types';

/**
 * The onboarding panel scores jobs without their descriptions, to avoid
 * shipping ~3.8MB per refresh. These pin the two properties that makes safe:
 * a missing description must not be read as "no skills matched" (which would
 * silently deflate every score), and the omission must cost only the skills
 * feature.
 */

const profile: Profile = {
  id: 'u1',
  email: null,
  full_name: null,
  target_titles: ['Program Manager'],
  seniority: [],
  industries: [],
  locations: [],
  remote_modes: [],
  min_salary: null,
  salary_currency: 'USD',
  company_sizes: [],
  dealbreakers: [],
  onboarding_completed_at: null,
};

const job = {
  id: 'j1',
  title: 'Senior Program Manager',
  company: 'Acme',
  location: 'Portland, OR',
  remote_mode: 'remote',
  salary_min: 120000,
  salary_max: 160000,
  source_type: 'greenhouse',
  posted_at: new Date().toISOString(),
  dealbreaker_flags: [],
  education_level: null,
  education_equivalent_ok: null,
  years_experience_min: null,
} as unknown as Job;

const withDescription = { ...job, description: 'We need Financial Modeling and SQL.' } as Job;
const withoutDescription = { ...job, description: null } as Job;

const resume = { ...EMPTY_RESUME_SIGNAL, skills: ['Financial Modeling', 'SQL'] };

function score(j: Job, r: typeof resume) {
  const features = extractFeatures(j, { profile, resume: r });
  return { score: scoreWithWeights(features, DEFAULT_WEIGHTS, []).score, features };
}

describe('scoring without a description', () => {
  it('withholding skills gives the neutral value, not zero', () => {
    // The trap: pass the skills but drop the description and every job looks
    // like a total skills mismatch, deflating the whole count.
    const neutral = score(withoutDescription, { ...resume, skills: [] });
    const naive = score(withoutDescription, resume);

    expect(neutral.features.skills_match).toBe(0.5);
    expect(naive.features.skills_match).toBe(0);
    expect(neutral.score).toBeGreaterThan(naive.score);
  });

  it('costs only the skills feature, not the rest', () => {
    const full = score(withDescription, resume);
    const panel = score(withoutDescription, { ...resume, skills: [] });

    for (const key of Object.keys(full.features) as (keyof typeof full.features)[]) {
      if (key === 'skills_match') continue;
      expect(panel.features[key]).toBe(full.features[key]);
    }
  });

  it('keeps the panel score close to the full score', () => {
    const full = score(withDescription, resume);
    const panel = score(withoutDescription, { ...resume, skills: [] });

    // Measured against 400 real matches the average gap was 2.8 points and the
    // largest 6.5; skills carry weight 2.0 of 15.4, capping it near 13.
    expect(Math.abs(full.score - panel.score)).toBeLessThanOrEqual(13);
  });

  it('still reads dealbreakers from stored flags with no description', () => {
    const flagged = { ...withoutDescription, dealbreaker_flags: ['on_call'] } as unknown as Job;
    const picky = { ...profile, dealbreakers: ['on_call'] } as Profile;
    const features = extractFeatures(flagged, { profile: picky, resume });
    expect(scoreWithWeights(features, DEFAULT_WEIGHTS, ['on_call']).score).toBeLessThan(
      scoreWithWeights(features, DEFAULT_WEIGHTS, []).score,
    );
  });
});
