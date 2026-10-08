import { describe, expect, it } from 'vitest';
import { EMPTY_RESUME_SIGNAL, type ResumeSignal } from '@/lib/types';
import { generalDrillQuestion, generalPlan, resumeQuestions } from '../general-plan';

const candidate: ResumeSignal = {
  ...EMPTY_RESUME_SIGNAL,
  titles: ['Program Manager', 'Project Coordinator'],
  skills: ['Salesforce', 'SQL'],
};

describe('generalPlan', () => {
  it('asks eight questions, opening with tell me about yourself and closing with a failure', () => {
    const plan = generalPlan(candidate, 0);
    expect(plan.questions).toHaveLength(8);
    expect(plan.questions[0].id).toBe('tell_me_about_yourself');
    expect(plan.questions[7].id).toBe('time_you_failed');
  });

  it('builds questions from the latest title and top skill', () => {
    const plan = generalPlan(candidate, 0);
    const fromResume = plan.questions.filter((q) => q.source === 'strength');
    expect(fromResume.map((q) => q.targets)).toEqual(['Program Manager', 'Salesforce']);
    expect(fromResume.every((q) => q.expectStory)).toBe(true);
  });

  it('never asks why this role, since there is no role', () => {
    for (const seed of [0, 1, 2, 3, 4, 5]) {
      expect(generalPlan(candidate, seed).questions.some((q) => q.id === 'why_this_role')).toBe(false);
    }
  });

  it('has no repeated questions', () => {
    for (const seed of [0, 1, 2, 3, 4, 5]) {
      const ids = generalPlan(candidate, seed).questions.map((q) => q.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('still fills eight questions from an empty resume', () => {
    const plan = generalPlan(EMPTY_RESUME_SIGNAL, 0);
    expect(plan.questions).toHaveLength(8);
    expect(plan.questions.some((q) => q.source === 'strength')).toBe(false);
  });

  it('varies the middle questions from one session to the next', () => {
    const middle = (seed: number) => generalPlan(candidate, seed).questions.slice(1, 7).map((q) => q.id).join();
    expect(middle(0)).not.toBe(middle(1));
  });

  it('records that no job is behind the plan', () => {
    expect(generalPlan(candidate, 0).briefSnapshot).toEqual({
      jobTitle: null,
      company: null,
      gapLabels: [],
      strengthLabels: [],
    });
  });
});

describe('resumeQuestions', () => {
  it('skips what the resume does not have', () => {
    expect(resumeQuestions({ ...EMPTY_RESUME_SIGNAL, skills: ['Excel'] }).map((q) => q.targets)).toEqual(['Excel']);
    expect(resumeQuestions(EMPTY_RESUME_SIGNAL)).toEqual([]);
  });
});

describe('generalDrillQuestion', () => {
  it('drills a resume question when there is one', () => {
    expect(generalDrillQuestion(generalPlan(candidate, 0))?.targets).toBe('Program Manager');
  });

  it('falls back to the second question with an empty resume', () => {
    const plan = generalPlan(EMPTY_RESUME_SIGNAL, 0);
    expect(generalDrillQuestion(plan)?.id).toBe(plan.questions[1].id);
  });
});
