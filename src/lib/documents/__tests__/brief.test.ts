import { describe, expect, it } from 'vitest';
import { EMPTY_RESUME_SIGNAL } from '@/lib/types';
import {
  DESCRIPTION_EXCERPT_CHARS,
  buildBrief,
  excerptDescription,
  requirementsForPrompt,
  gaps,
  strengths,
} from '../brief';
import type { RequirementRow } from '@/app/feed/decision-card';

const role = {
  jobId: 'job-1',
  title: 'Senior Financial Analyst',
  company: 'Acme',
  location: 'Denver, CO',
  remoteMode: 'hybrid',
  seniorityLevel: 'senior',
  employmentType: 'full_time',
  url: 'https://example.com/job',
  postedAt: '2026-08-01',
  synopsis: 'Owns the monthly close.',
};

const rows: RequirementRow[] = [
  { label: '5+ years in finance', status: 'met' },
  { label: "Bachelor's degree", status: 'met' },
  { label: 'NetSuite', status: 'unmet', reason: 'not found on your resume' },
  { label: 'CPA or CFA', status: 'unknown' },
];

describe('buildBrief', () => {
  it('carries the corrected signal through untouched', () => {
    const candidate = { ...EMPTY_RESUME_SIGNAL, years_experience: 7 };
    expect(buildBrief({ candidate, role, asks: [], rows: [], score: 61 }).candidate).toBe(candidate);
  });

  it('keeps the score, so a stretch can be written differently from a shoo-in', () => {
    expect(buildBrief({ candidate: EMPTY_RESUME_SIGNAL, role, asks: [], rows, score: 61 }).fit.score)
      .toBe(61);
  });

  it('moves the description into a bounded excerpt', () => {
    const brief = buildBrief({
      candidate: EMPTY_RESUME_SIGNAL,
      role: { ...role, description: 'x'.repeat(9000) },
      asks: [],
      rows: [],
      score: null,
    });
    expect(brief.role.descriptionExcerpt).toHaveLength(DESCRIPTION_EXCERPT_CHARS);
    expect(brief.role).not.toHaveProperty('description');
  });

  it('has no excerpt when the posting has no description', () => {
    for (const description of [null, undefined, '', '   ']) {
      const brief = buildBrief({
        candidate: EMPTY_RESUME_SIGNAL,
        role: { ...role, description },
        asks: [],
        rows: [],
        score: null,
      });
      expect(brief.role.descriptionExcerpt).toBeNull();
    }
  });

  it('leaves a short description whole', () => {
    expect(excerptDescription('Short and complete.')).toBe('Short and complete.');
  });
});

describe('gaps and strengths', () => {
  const fit = { asks: [], rows, score: 61 };

  it('treats unknown as neither', () => {
    // A letter apologising for something the person may well have is worse
    // than silence, and "we could not check" is not "they do not have it".
    expect(gaps(fit).map((r) => r.label)).toEqual(['NetSuite']);
    expect(strengths(fit).map((r) => r.label)).toEqual(['5+ years in finance', "Bachelor's degree"]);
  });

  it('returns nothing rather than throwing when the job was never read', () => {
    const empty = { asks: [], rows: [], score: null };
    expect(gaps(empty)).toEqual([]);
    expect(strengths(empty)).toEqual([]);
  });
});

describe('requirementsForPrompt', () => {
  // The shape read-posting.ts stores in jobs.requirements.
  const stored = [
    { label: '5+ years in program management', kind: 'credential', area: 'program_management', years: 5 },
    { label: 'Stakeholder management', kind: 'domain', area: null, years: null },
    { label: 'Salesforce', kind: 'tool', area: null, years: null },
  ];

  it('turns the stored list into one prompt line per requirement', () => {
    expect(requirementsForPrompt(stored)).toBe(
      '- 5+ years in program management\n- Stakeholder management\n- Salesforce',
    );
  });

  it('is never empty for a stored list, which the old string check always was', () => {
    expect(typeof stored === 'string').toBe(false);
    expect(requirementsForPrompt(stored)).not.toBeNull();
  });

  it('is null when there is nothing to list', () => {
    expect(requirementsForPrompt(null)).toBeNull();
    expect(requirementsForPrompt([])).toBeNull();
    expect(requirementsForPrompt('not a list')).toBeNull();
  });

  it('skips malformed entries and blank labels rather than printing them', () => {
    expect(
      requirementsForPrompt([
        { label: 'SQL', kind: 'tool', area: null, years: null },
        { label: '   ', kind: 'tool', area: null, years: null },
        { label: 'No kind' },
        null,
        'loose string',
      ]),
    ).toBe('- SQL');
  });
});
