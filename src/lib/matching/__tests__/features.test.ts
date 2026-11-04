import { describe, expect, it } from 'vitest';
import {
  dealbreakerFlags,
  detectDealbreakers,
  extractFeatures,
  inferJobSeniority,
  learningTokens,
  tokenize,
} from '../features';
import type { IngestedJob, MatchProfile, Profile } from '@/lib/types';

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

function makeJob(overrides: Partial<IngestedJob> = {}): IngestedJob {
  return {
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
    posted_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('tokenize', () => {
  it('lowercases, splits, and drops stopwords', () => {
    expect(tokenize('Senior Engineer of the Platform')).toEqual([
      'senior',
      'engineer',
      'platform',
    ]);
  });

  it('keeps technical tokens intact', () => {
    expect(tokenize('C++ and C# / Node.js')).toContain('c++');
    expect(tokenize('C++ and C# / Node.js')).toContain('c#');
  });

  it('handles null and empty input', () => {
    expect(tokenize(null)).toEqual([]);
    expect(tokenize('')).toEqual([]);
  });
});

describe('inferJobSeniority', () => {
  it.each([
    ['Chief Technology Officer', 'exec'],
    ['VP of Engineering', 'vp'],
    ['Director of Product', 'director'],
    ['Principal Engineer', 'principal'],
    ['Staff Software Engineer', 'staff'],
    ['Senior Backend Engineer', 'senior'],
    ['Junior Developer', 'junior'],
    ['Engineering Intern', 'intern'],
  ] as const)('reads %s as %s', (title, expected) => {
    expect(inferJobSeniority(title)).toBe(expected);
  });

  it('returns null when the title carries no level', () => {
    expect(inferJobSeniority('Software Engineer')).toBeNull();
  });

  // Every case below is a real title from the index that was being labelled
  // wrongly. A wrong level is worse than none: the card states it as fact and
  // the scorer ranks on it.
  it.each([
    // `exec` used to win because its `president` matches "Vice President".
    ['Vice President of Product', 'vp'],
    ['Vice President, Clinical Development', 'vp'],
    ['Senior Vice President, Finance and Capital', 'vp'],
    ['SVP, Corporate Development', 'vp'],
    // Plain "President" is still the C-suite sense.
    ['President and General Manager', 'exec'],
  ] as const)('reads %s as %s', (title, expected) => {
    expect(inferJobSeniority(title)).toBe(expected);
  });

  it.each([
    // "Architect" names a function; these state no level at all.
    'Solutions Architect',
    'Data Architect',
    'Cloud Solutions Architect',
    // "Fellow" here is a training post, not a Distinguished Fellow.
    'Clinical Fellow Speech Language Pathologist (CFY)',
    'Education Fellow',
    // Function words that must never imply a level.
    'Product Manager',
    'Program Manager',
    'Product Owner',
    'Engineering Manager',
    'Warehouse Supervisor',
    'Analyst III',
    'Software Engineer L4',
  ])('reads no level from %s', (title) => {
    expect(inferJobSeniority(title)).toBeNull();
  });

  it('lets a stated level win over a function word', () => {
    // `staff` was tested before `senior`, so "architect" hid the real level.
    expect(inferJobSeniority('Senior Solutions Architect')).toBe('senior');
    expect(inferJobSeniority('Sr. Customer Technical Architect')).toBe('senior');
    expect(inferJobSeniority('Associate Fellow')).toBe('junior');
    expect(inferJobSeniority('Staff Architect')).toBe('staff');
  });

  it('does not read a lead engineer out of lead generation', () => {
    expect(inferJobSeniority('Lead Generation Specialist')).toBeNull();
    expect(inferJobSeniority('Lead Data Engineer')).toBe('senior');
  });

  it('reads apprenticeships as intern-level', () => {
    expect(inferJobSeniority('Electrical Apprentice')).toBe('intern');
  });
});

describe('extractFeatures', () => {
  const profile: MatchProfile = { profile: makeProfile(), resume: null };

  it('produces every feature in [0,1]', () => {
    const f = extractFeatures(makeJob(), profile);
    for (const [name, value] of Object.entries(f)) {
      expect(value, name).toBeGreaterThanOrEqual(0);
      expect(value, name).toBeLessThanOrEqual(1);
    }
  });

  it('scores an exact title match far above an unrelated one', () => {
    const exact = extractFeatures(makeJob(), profile);
    const unrelated = extractFeatures(makeJob({ title: 'Dental Hygienist' }), profile);
    expect(exact.title_match).toBeGreaterThan(0.9);
    expect(unrelated.title_match).toBeLessThan(0.2);
  });

  describe('location, read as places', () => {
    const sfProfile: MatchProfile = {
      profile: makeProfile({ locations: ['San Francisco, CA'], remote_modes: ['onsite', 'hybrid'] }),
      resume: null,
    };

    it('gives full location credit in their city however it is spelled', () => {
      const f = extractFeatures(makeJob({ location: 'San Francisco, California, USA', remote_mode: 'onsite' }), sfProfile);
      expect(f.location_match).toBe(1);
      expect(f.remote_match).toBe(1);
    });

    it('gives none to an office in another city, and less work mode credit', () => {
      const f = extractFeatures(makeJob({ location: 'Boston, Massachusetts, USA', remote_mode: 'hybrid' }), sfProfile);
      expect(f.location_match).toBe(0);
      expect(f.remote_match).toBe(0.25);
    });

    it('stays neutral when the posting names no place', () => {
      const f = extractFeatures(makeJob({ location: 'United States', remote_mode: 'onsite' }), sfProfile);
      expect(f.location_match).toBe(0.5);
      expect(f.remote_match).toBe(1);
    });

    it('counts the Bay Area for San Francisco', () => {
      const f = extractFeatures(makeJob({ location: 'SF Bay Area', remote_mode: 'hybrid' }), sfProfile);
      expect(f.location_match).toBe(1);
    });
  });

  it('penalises a work mode the user did not ask for', () => {
    const onsite = extractFeatures(makeJob({ remote_mode: 'onsite' }), profile);
    expect(onsite.remote_match).toBeLessThan(0.2);
  });

  it('treats unknown salary as neutral, not as bad', () => {
    const unknown = extractFeatures(
      makeJob({ salary_min: null, salary_max: null }),
      profile,
    );
    const below = extractFeatures(
      makeJob({ salary_min: 80_000, salary_max: 90_000 }),
      profile,
    );
    expect(unknown.salary_match).toBeGreaterThan(below.salary_match);
    expect(unknown.salary_match).toBeCloseTo(0.5, 1);
  });

  it('decays recency with age', () => {
    const fresh = extractFeatures(makeJob(), profile);
    const old = extractFeatures(
      makeJob({ posted_at: new Date(Date.now() - 60 * 86_400_000).toISOString() }),
      profile,
    );
    expect(fresh.recency).toBeGreaterThan(0.9);
    expect(old.recency).toBeLessThan(0.1);
  });

  it('uses resume skills when present', () => {
    const withResume: MatchProfile = {
      profile: makeProfile(),
      resume: {
        skills: ['TypeScript', 'Postgres', 'Kubernetes'],
        years_experience: 10,
        titles: ['Staff Engineer'],
        industries: ['fintech'],
        experience_areas: [],
        location: null,
        seniority: 'staff',
    education_level: null,
      },
    };
    const f = extractFeatures(makeJob(), withResume);
    expect(f.skills_match).toBeGreaterThan(0.3);
  });
});

describe('dealbreakerFlags', () => {
  // These flags are stored on the job (jobs.dealbreaker_flags) so onboarding
  // can count them in SQL, so they must be profile-independent — unlike
  // detectDealbreakers, which only reports what a given user cares about.
  it('reports every deal-breaker present, regardless of any profile', () => {
    const job = makeJob({
      description: 'On-call rotation required. Must hold a security clearance.',
    });
    expect(dealbreakerFlags(job).sort()).toEqual(['on_call', 'security_clearance']);
  });

  it('returns nothing for a clean posting', () => {
    expect(dealbreakerFlags(makeJob())).toEqual([]);
  });

  it('flags onsite from the structured field, not just the text', () => {
    expect(dealbreakerFlags(makeJob({ remote_mode: 'onsite', description: 'Great team.' }))).toEqual(
      ['onsite_required'],
    );
  });

  it('agrees with detectDealbreakers for a user who declared them all', () => {
    // The stored flags feed onboarding counts while detectDealbreakers feeds
    // scoring; if the two ever disagree, a job would be counted out but still
    // scored in (or vice versa). Same patterns, so they must not drift.
    const job = makeJob({
      description: 'Frequent travel. Contract position. We cannot sponsor visas.',
      remote_mode: 'onsite',
    });
    const declaredAll = makeProfile({
      dealbreakers: [
        'travel',
        'on_call',
        'onsite_required',
        'no_sponsorship',
        'contract_only',
        'security_clearance',
        'unpaid_equity_only',
      ],
    });
    expect(dealbreakerFlags(job).sort()).toEqual(detectDealbreakers(job, declaredAll).sort());
  });

  it('reads title and location too, not only the description', () => {
    expect(dealbreakerFlags(makeJob({ title: 'Engineer (Contract Only)' }))).toContain(
      'contract_only',
    );
  });

  // Real text pulled from live postings. "unpaid" used to be an unqualified
  // alternative in the pattern, so all five negatives below were flagged as
  // equity-only pay — and because that flag hides a job, each one silently
  // dropped a good role.
  it.each([
    'This is an unpaid position. To apply, the cover letter should include…',
    'This is a year long commitment, unpaid. Opportunities to explore areas of interest.',
    'Compensation is equity-only until we close the round.',
    'There is no salary attached to this advisory seat.',
  ])('flags genuinely unpaid work: %s', (description) => {
    expect(dealbreakerFlags(makeJob({ description }))).toContain('unpaid_equity_only');
  });

  it.each([
    'One hour, thinking out loud side by side. No take-home, no unpaid homework, ever.',
    'Contact payers to investigate delayed, pending, or unpaid claims.',
    'Sabbatical: after two years, enjoy up to three months away (unpaid) to recharge.',
    'Follow up with sellers to resolve failed or unpaid subscription charges.',
    'Monitor organic and unpaid Shopping tab performance in Google Search Console.',
  ])('does not flag an unrelated use of "unpaid": %s', (description) => {
    expect(dealbreakerFlags(makeJob({ description }))).not.toContain('unpaid_equity_only');
  });
});

describe('detectDealbreakers', () => {
  it('only reports deal-breakers the user declared', () => {
    const job = makeJob({ description: 'This role requires on-call rotation.' });
    expect(detectDealbreakers(job, makeProfile())).toEqual([]);
    expect(detectDealbreakers(job, makeProfile({ dealbreakers: ['on_call'] }))).toEqual([
      'on_call',
    ]);
  });

  it('flags onsite from the structured field, not just the text', () => {
    const job = makeJob({ remote_mode: 'onsite', description: 'Great team.' });
    expect(
      detectDealbreakers(job, makeProfile({ dealbreakers: ['onsite_required'] })),
    ).toEqual(['onsite_required']);
  });

  it('detects clearance and sponsorship language', () => {
    const job = makeJob({
      description: 'Must hold an active TS/SCI security clearance. We are unable to sponsor visas.',
    });
    const hits = detectDealbreakers(
      job,
      makeProfile({ dealbreakers: ['security_clearance', 'no_sponsorship'] }),
    );
    expect(hits).toContain('security_clearance');
    expect(hits).toContain('no_sponsorship');
  });

  it('fires the sponsorship deal breaker on every phrasing the posting reader tags', () => {
    const profile = makeProfile({ dealbreakers: ['no_sponsorship'] });
    for (const description of [
      'We are not able to sponsor work visas for this position.',
      'The company does not offer sponsorship.',
      'Applicants must be authorized to work without sponsorship.',
    ]) {
      expect(detectDealbreakers(makeJob({ description }), profile)).toContain('no_sponsorship');
    }
    // A posting that sponsors isn't flagged.
    expect(detectDealbreakers(makeJob({ description: 'Visa sponsorship is available.' }), profile)).toEqual([]);
  });
});

describe('learningTokens', () => {
  it('namespaces tokens by facet', () => {
    const tokens = learningTokens(makeJob());
    expect(tokens).toContain('company:acme');
    expect(tokens).toContain('source:remotive');
    expect(tokens).toContain('remote:remote');
    expect(tokens).toContain('seniority:staff');
    expect(tokens.some((t) => t.startsWith('title:'))).toBe(true);
  });
});
