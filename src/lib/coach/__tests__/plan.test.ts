import { describe, it, expect } from 'vitest';
import { buildBrief } from '@/lib/documents/brief';
import { mergeSignal, readOverrides } from '@/lib/resume/signal-merge';
import { templatePlan, validatePlan } from '../plan';
import type { CoachFocus } from '../focus';
import type { RequirementRow } from '@/app/feed/decision-card';
import type { PostingRequirement } from '@/lib/jobs/read-posting';
import type { CoachQuestion, CoachQuestionSource } from '@/lib/types';

const row = (label: string, status: RequirementRow['status']): RequirementRow => ({ label, status });

function briefWith(asks: PostingRequirement[], rows: RequirementRow[]) {
  return buildBrief({
    candidate: mergeSignal(null, readOverrides(null)),
    role: {
      jobId: 'job-1',
      title: 'Finance Manager',
      company: 'Acme',
      location: null,
      remoteMode: null,
      seniorityLevel: null,
      employmentType: 'full_time',
      url: null,
      postedAt: null,
      synopsis: null,
      description: null,
    },
    asks,
    rows,
    score: 71,
  });
}

describe('templatePlan', () => {
  const asks: PostingRequirement[] = [
    { label: 'CPA', kind: 'credential', area: null, years: null },
    { label: 'NetSuite', kind: 'tool', area: null, years: null },
  ];
  const rows: RequirementRow[] = [
    row('CPA', 'unmet'),
    row('NetSuite', 'unmet'),
    row("Bachelor's degree", 'met'),
    row('5+ years experience', 'met'),
    row('SQL', 'met'),
  ];
  const focus: CoachFocus = {
    gaps: rows.filter((r) => r.status === 'unmet'),
    strengths: rows.filter((r) => r.status === 'met'),
    weakFeatures: [],
  };

  it('produces eight questions with the fixed opener and closer', () => {
    const plan = templatePlan(briefWith(asks, rows), focus, 0);
    expect(plan.questions).toHaveLength(8);
    expect(plan.questions[0].id).toBe('tell_me_about_yourself');
    expect(plan.questions[7].id).toBe('time_you_failed');
    expect(plan.generatedBy).toBe('template');
  });

  it('turns each gap into a targeted question and keeps one strength', () => {
    const plan = templatePlan(briefWith(asks, rows), focus, 0);
    const gapTargets = plan.questions.filter((q) => q.source === 'gap').map((q) => q.targets);
    expect(gapTargets).toEqual(['CPA', 'NetSuite']);
    expect(plan.questions.filter((q) => q.source === 'strength')).toHaveLength(1);
  });

  it('keys the gap wording on the requirement kind', () => {
    const plan = templatePlan(briefWith(asks, rows), focus, 0);
    const cpa = plan.questions.find((q) => q.targets === 'CPA');
    const netsuite = plan.questions.find((q) => q.targets === 'NetSuite');
    expect(cpa?.text).toContain('closest thing you have done');
    expect(netsuite?.text).toContain('on real work');
  });

  it('records the brief snapshot', () => {
    const plan = templatePlan(briefWith(asks, rows), focus, 0);
    expect(plan.briefSnapshot.gapLabels).toEqual(['CPA', 'NetSuite']);
    expect(plan.briefSnapshot.strengthLabels).toEqual(["Bachelor's degree", '5+ years experience', 'SQL']);
  });
});

describe('validatePlan', () => {
  const focus: CoachFocus = {
    gaps: [row('A', 'unmet'), row('B', 'unmet'), row('C', 'unmet')],
    strengths: [row('S', 'met')],
    weakFeatures: [],
  };
  const q = (source: CoachQuestionSource, targets: string | null): CoachQuestion => ({
    id: `${source}:${targets ?? 'x'}`,
    text: '?',
    source,
    targets,
    competency: null,
    expectStory: false,
  });

  it('accepts eight questions with three gap targets, a strength, and three classics', () => {
    const plan = [
      q('gap', 'A'), q('gap', 'B'), q('gap', 'C'), q('strength', 'S'),
      q('classic', null), q('classic', null), q('classic', null), q('gap', 'A'),
    ];
    expect(validatePlan(plan, focus)).toBe(true);
  });

  it('rejects a plan with fewer than three gap-targeted questions', () => {
    const plan = [
      q('gap', 'A'), q('gap', 'B'), q('strength', 'S'),
      q('classic', null), q('classic', null), q('classic', null), q('classic', null), q('classic', null),
    ];
    expect(validatePlan(plan, focus)).toBe(false);
  });

  it('rejects a plan that is not eight questions', () => {
    const plan = [q('gap', 'A'), q('gap', 'B'), q('gap', 'C'), q('strength', 'S')];
    expect(validatePlan(plan, focus)).toBe(false);
  });
});
