import { describe, expect, it } from 'vitest';
import { checkedVerdicts, judgeableRequirements } from '../judge-requirements';
import { requirementsCeiling, qualificationRows } from '@/lib/matching/requirements';
import type { PostingRequirement } from '../read-posting';
import type { RequirementVerdict } from '@/lib/types';

const req = (label: string, kind: PostingRequirement['kind'] = 'domain', years: number | null = null): PostingRequirement => ({
  label,
  kind,
  area: null,
  years,
});

const RESUME = `Program Manager, Veterans Community Center, 2019-2024
Led cross-functional teams of 12 across intake, housing and employment services.
Managed a $1.2M annual program budget and reported outcomes to the board.`;

describe('judgeableRequirements', () => {
  it('leaves countable years asks to arithmetic', () => {
    const asked = judgeableRequirements([
      req('10+ years in security', 'credential', 10),
      req('Program management experience'),
      req('PMP certification', 'credential'),
    ]);
    expect(asked.map((r) => r.label)).toEqual(['Program management experience', 'PMP certification']);
  });
});

describe('checkedVerdicts', () => {
  const asked = [req('Program management experience'), req('Cross-functional leadership'), req('Cloud SaaS experience')];

  it('keeps a met whose quote is really in the résumé', () => {
    const out = checkedVerdicts(asked, [{ index: 0, status: 'met', evidence: 'Program Manager, Veterans Community Center' }], RESUME);
    expect(out).toEqual([{ label: 'Program management experience', status: 'met', evidence: 'Program Manager, Veterans Community Center' }]);
  });

  it('ignores case, quote marks and spacing when checking the quote', () => {
    const out = checkedVerdicts(asked, [{ index: 1, status: 'met', evidence: '"led  cross-functional teams of 12"' }], RESUME);
    expect(out[0].status).toBe('met');
  });

  it('downgrades a met whose quote is not in the résumé', () => {
    // A paraphrase: true in spirit, but not a quote, so it can't be trusted.
    const out = checkedVerdicts(asked, [{ index: 2, status: 'met', evidence: 'Built SaaS products in the cloud' }], RESUME);
    expect(out).toEqual([{ label: 'Cloud SaaS experience', status: 'unknown', evidence: null }]);
  });

  it('downgrades a met with no quote at all', () => {
    const out = checkedVerdicts(asked, [{ index: 0, status: 'met', evidence: null }], RESUME);
    expect(out[0].status).toBe('unknown');
  });

  it('drops answers to requirements that were never asked, and duplicates', () => {
    const out = checkedVerdicts(
      asked,
      [
        { index: 7, status: 'met', evidence: 'Program Manager' },
        { index: 2, status: 'unmet', evidence: 'ignored' },
        { index: 2, status: 'met', evidence: 'Program Manager' },
      ],
      RESUME,
    );
    expect(out).toEqual([{ label: 'Cloud SaaS experience', status: 'unmet', evidence: null }]);
  });
});

describe('verdicts on the checklist', () => {
  const candidate = { yearsExperience: 10, educationLevel: 'bachelors', resumeText: RESUME.toLowerCase() };
  const extracted = [
    req('Technical program management experience'),
    req('10+ years in security', 'credential', 10),
    req('Cloud-native SaaS environment experience'),
    req('CISM or CISSP certification', 'tool'),
  ];

  it('lets a verdict decide a row word matching got wrong', () => {
    // Word matching needs "technical", which the résumé never uses, so
    // without a verdict a program manager reads as missing it.
    const facts = { yearsExperienceMin: null, educationLevel: null, educationEquivalentOk: false };
    const plain = qualificationRows(facts, candidate, extracted);
    expect(plain[0]).toMatchObject({ label: 'Technical program management experience', status: 'unmet' });

    const verdicts: RequirementVerdict[] = [
      { label: 'Technical program management experience', status: 'met', evidence: 'Program Manager, Veterans Community Center' },
    ];
    const judged = qualificationRows(facts, candidate, extracted, verdicts);
    expect(judged[0]).toEqual({
      label: 'Technical program management experience',
      status: 'met',
      reason: 'your résumé: "Program Manager, Veterans Community Center"',
    });
  });

  it('never lets a verdict override the arithmetic on a years ask', () => {
    const facts = { yearsExperienceMin: null, educationLevel: null, educationEquivalentOk: false };
    const security: PostingRequirement = { label: '10+ years in security', kind: 'credential', area: 'security', years: 10 };
    const who = { ...candidate, experienceAreas: [{ area: 'program_management', years: 10 }] };
    const verdicts: RequirementVerdict[] = [{ label: '10+ years in security', status: 'met', evidence: 'Program Manager' }];

    const plain = qualificationRows(facts, who, [security]);
    const judged = qualificationRows(facts, who, [security], verdicts);
    expect(plain[0].status).toBe('unmet');
    expect(judged).toEqual(plain);
  });

  it('moves the ceiling when verdicts change what is met', () => {
    const facts = { yearsExperienceMin: null, educationLevel: null, educationEquivalentOk: false };
    const allMet: RequirementVerdict[] = [
      { label: 'Technical program management experience', status: 'met', evidence: 'Program Manager' },
      { label: 'Cloud-native SaaS environment experience', status: 'met', evidence: 'Program Manager' },
      { label: 'CISM or CISSP certification', status: 'met', evidence: 'Program Manager' },
    ];
    const without = requirementsCeiling(qualificationRows(facts, candidate, extracted));
    const withVerdicts = requirementsCeiling(qualificationRows(facts, candidate, extracted, allMet));
    expect(withVerdicts).toBeGreaterThan(without);
  });
});
