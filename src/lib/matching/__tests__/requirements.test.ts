import { describe, expect, it } from 'vitest';
import {
  MIN_ROWS_FOR_CEILING,
  qualificationRows,
  requirementRows,
  requirementsCeiling,
  requirementsFit,
  type RequirementRow,
} from '../requirements';
import { computeMatch } from '../score';
import { extractFeatures } from '../features';
import { DEFAULT_WEIGHTS } from '../heuristic';
import {
  EMPTY_RESUME_SIGNAL,
  type IngestedJob,
  type MatchProfile,
  type Profile,
  type ScoringState,
} from '@/lib/types';

const row = (status: RequirementRow['status']): RequirementRow => ({ label: status, status });

describe('requirementsFit', () => {
  it('is null when there is nothing to check', () => {
    expect(requirementsFit([])).toBeNull();
  });

  it('gives full credit for met, half for unknown, none for unmet', () => {
    expect(requirementsFit([row('met')])).toBe(1);
    expect(requirementsFit([row('unknown')])).toBe(0.5);
    expect(requirementsFit([row('unmet')])).toBe(0);
    expect(requirementsFit([row('met'), row('unmet')])).toBe(0.5);
  });
});

describe('requirementsCeiling', () => {
  it('does not cap on too few rows to judge by', () => {
    const thin = Array.from({ length: MIN_ROWS_FOR_CEILING - 1 }, () => row('unmet'));
    expect(requirementsCeiling(thin)).toBe(100);
  });

  it('does not cap when everything is met', () => {
    expect(requirementsCeiling([row('met'), row('met'), row('met')])).toBe(100);
  });

  it('keeps a job meeting under half its asks out of strong territory', () => {
    const rows = [row('met'), row('unmet'), row('unmet'), row('unmet'), row('met')];
    expect(requirementsCeiling(rows)).toBeLessThanOrEqual(60);
  });

  it('bottoms out at 30 when nothing is met', () => {
    expect(requirementsCeiling([row('unmet'), row('unmet'), row('unmet')])).toBe(30);
  });
});

describe('qualificationRows', () => {
  const facts = {
    yearsExperienceMin: null,
    educationLevel: null,
    educationEquivalentOk: false,
    employmentType: 'full_time',
    // The value jobs.sponsorship really holds. This fixture used 'none', the
    // same wrong value the code checked for, which is why a row that never
    // showed on a real card still passed here.
    sponsorship: 'not_offered',
  };
  const candidate = { yearsExperience: 8, educationLevel: 'bachelors', resumeText: '' };

  it('leaves out employment type and sponsorship, which are not qualifications', () => {
    // The card still shows them...
    expect(requirementRows(facts, candidate).map((r) => r.label)).toEqual([
      'Full-time role',
      'Must already be authorised to work here',
    ]);
    // ...but "Full-time role" is always met and would hand every job a free point.
    expect(qualificationRows(facts, candidate)).toEqual([]);
  });
});

// ---------------------------------------------------------------- end to end

/**
 * The case that prompted this: a Senior TPM, Security posting at Wiz showed
 * "4 of 10 met" beside a score of 90. Title, pay, level and remote all lined
 * up; almost none of the qualifications did.
 */
describe('a strong title match with mostly unmet requirements', () => {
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

  it('is not capped before the posting is read — one known row is too thin', () => {
    const unread = computeMatch(base, matchProfile, state);
    expect(unread.signals.requirements_ceiling).toBeUndefined();
    // Only the degree row exists yet, and it is met.
    expect(extractFeatures(base, matchProfile).requirements_match).toBe(1);
  });

  it('is neutral when the posting states nothing checkable', () => {
    const silent = { ...base, education_level: null };
    expect(extractFeatures(silent, matchProfile).requirements_match).toBe(0.5);
  });

  it('is capped out of strong territory once the requirements are known', () => {
    const read = computeMatch({ ...base, requirements }, matchProfile, state);
    expect(read.signals.requirements_ceiling).toBeDefined();
    expect(read.score).toBeLessThanOrEqual(read.signals.requirements_ceiling ?? 100);
    expect(read.score).toBeLessThan(65);
  });

  it('scores the same job high again when the résumé does cover the asks', () => {
    const qualified: MatchProfile = {
      ...matchProfile,
      resume: {
        ...resume,
        experience_areas: [
          { area: 'program_management', years: 10 },
          { area: 'security', years: 10 },
        ],
      },
      resumeText:
        (matchProfile.resumeText ?? '') +
        ' technical project and program management for a cloud-native saas security platform. ' +
        'deep knowledge of the security and compliance landscape. cism and cissp certification. ' +
        'bs in computer science and mis, a related it field.',
    };
    const read = computeMatch({ ...base, requirements }, qualified, state);
    expect(read.signals.requirements_ceiling).toBeUndefined();
    expect(read.score).toBeGreaterThanOrEqual(80);
  });
});

describe('one years ask, read two ways', () => {
  it('shows the read ask instead of repeating the deterministic one', () => {
    const facts = { yearsExperienceMin: 10, educationLevel: null, educationEquivalentOk: false };
    const candidate = { yearsExperience: 10, educationLevel: null, resumeText: '' };
    const extracted = [{ label: '10+ years experience', kind: 'credential' as const, area: null, years: 10 }];
    const rows = qualificationRows(facts, candidate, extracted);
    expect(rows.map((r) => r.label)).toEqual(['10+ years experience']);
  });
});

/**
 * The Pathward card: "Minimum of 8 years relevant experience", read with no
 * field named, showed "8+ years experience, your résumé shows 9" in green
 * while the score's experience bar sat at 25. Both now count the same years.
 */
describe('years asks that name no field', () => {
  const candidate = {
    yearsExperience: 9,
    educationLevel: 'bachelors',
    experienceAreas: [
      { area: 'program_management', years: 3 },
      { area: 'operations', years: 6 },
    ],
    resumeText: '',
  };
  const facts = (jobTitle: string) => ({
    yearsExperienceMin: 8,
    educationLevel: null,
    educationEquivalentOk: false,
    jobTitle,
  });
  const relevant = [{ label: '8+ years relevant experience', kind: 'credential' as const, area: null, years: 8 }];
  const plain = [{ label: '8+ years experience', kind: 'credential' as const, area: null, years: 8 }];

  it("counts only the years in the job title's field, and keeps the posting's wording", () => {
    const [row] = qualificationRows(facts('Risk Analyst Program Manager (Partner Risk & Analytics)'), candidate, relevant);
    expect(row).toEqual({
      label: '8+ years relevant experience',
      status: 'unmet',
      reason: 'your résumé shows 3 in program management',
    });
  });

  it('is unclear when neither the posting nor the title names a field', () => {
    const [row] = qualificationRows(facts('Partner Risk Lead'), candidate, relevant);
    expect(row.status).toBe('unknown');
  });

  it('counts every year for a plain ask when no field can be found', () => {
    const [row] = qualificationRows(facts('Partner Risk Lead'), candidate, plain);
    expect(row).toMatchObject({ status: 'met', reason: 'your résumé shows 9' });
  });

  it('agrees with the score: a plain ask in a titled field counts that field', () => {
    const [row] = qualificationRows(facts('Senior Program Manager'), candidate, plain);
    expect(row).toMatchObject({ status: 'unmet', reason: 'your résumé shows 3 in program management' });
  });

  it('uses the same rule for the bare number when the posting was not read', () => {
    const [row] = qualificationRows(facts('Senior Program Manager'), candidate, []);
    expect(row).toMatchObject({ label: '8+ years experience', status: 'unmet' });
  });
});
