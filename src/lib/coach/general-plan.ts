/**
 * The question plan for general practice: a session with no job behind it.
 *
 * With no posting there are no gaps or strengths to aim at, so the eight
 * questions come from the resume and from what most interviews ask anyway.
 * "Tell me about yourself" opens and "a time you failed" closes, as in a job
 * session; "why this role" is left out because there is no role. Deterministic
 * and needs no key; `seed` rotates the middle so back-to-back sessions differ.
 */

import type { CoachPlan, CoachQuestion, ResumeSignal } from '@/lib/types';
import { CLASSICS, TIME_YOU_FAILED, type ClassicQuestion } from './classics';

const PLAN_LENGTH = 8;

/** Classics that need a specific job to make sense. */
const NEEDS_A_JOB = new Set(['why_this_role']);

/** Questions that fit anyone, used after the resume-based ones. */
export const GENERAL_QUESTIONS: CoachQuestion[] = [
  {
    id: 'general_end_to_end',
    text: 'Describe the largest or most complex piece of work you have owned end to end.',
    source: 'classic',
    targets: null,
    competency: 'Ownership',
    expectStory: true,
  },
  {
    id: 'general_lead_without_authority',
    text: 'Tell me about a time you led something without holding formal authority over the people involved.',
    source: 'classic',
    targets: null,
    competency: 'Leadership',
    expectStory: true,
  },
  {
    id: 'general_learn_fast',
    text: 'Tell me about a time you had to learn something quickly to get the job done.',
    source: 'classic',
    targets: null,
    competency: 'Learning',
    expectStory: true,
  },
  {
    id: 'general_proudest',
    text: 'What piece of work are you proudest of, and what was your part in it?',
    source: 'classic',
    targets: null,
    competency: null,
    expectStory: true,
  },
];

function classicToQuestion(c: ClassicQuestion): CoachQuestion {
  return { id: c.id, text: c.text, source: 'classic', targets: null, competency: null, expectStory: c.expectStory };
}

function rotate<T>(items: T[], seed: number): T[] {
  if (items.length === 0) return items;
  const shift = ((seed % items.length) + items.length) % items.length;
  return items.map((_, i) => items[(i + shift) % items.length]);
}

/** Up to two questions drawn from the resume itself: the latest title, the top skill. */
export function resumeQuestions(candidate: ResumeSignal): CoachQuestion[] {
  const out: CoachQuestion[] = [];
  const title = candidate.titles[0]?.trim();
  if (title) {
    out.push({
      id: 'resume_latest_title',
      text: `Walk me through your time as ${title}. What did you own, and what are you proudest of there?`,
      source: 'strength',
      targets: title,
      competency: null,
      expectStory: true,
    });
  }
  const skill = candidate.skills[0]?.trim();
  if (skill) {
    out.push({
      id: 'resume_top_skill',
      text: `Tell me about a specific piece of work that shows your strength in ${skill}. What did you do, and what came of it?`,
      source: 'strength',
      targets: skill,
      competency: null,
      expectStory: true,
    });
  }
  return out;
}

export function generalPlan(candidate: ResumeSignal, seed: number): CoachPlan {
  const opener = CLASSICS[0];
  const middleClassics = rotate(
    CLASSICS.filter((c) => c !== opener && c.id !== TIME_YOU_FAILED.id && !NEEDS_A_JOB.has(c.id)),
    seed,
  ).map(classicToQuestion);
  const targeted = [...resumeQuestions(candidate), ...rotate(GENERAL_QUESTIONS, seed)];

  // Alternate a targeted question with a classic so the session doesn't run
  // all its hard story questions back to back.
  const middle: CoachQuestion[] = [];
  const slots = PLAN_LENGTH - 2;
  for (let i = 0; middle.length < slots && (i < targeted.length || i < middleClassics.length); i++) {
    if (i < targeted.length && middle.length < slots) middle.push(targeted[i]);
    if (i < middleClassics.length && middle.length < slots) middle.push(middleClassics[i]);
  }

  return {
    questions: [classicToQuestion(opener), ...middle, classicToQuestion(TIME_YOU_FAILED)],
    briefSnapshot: { jobTitle: null, company: null, gapLabels: [], strengthLabels: [] },
    generatedBy: 'template',
    createdAt: new Date().toISOString(),
  };
}

/** The one question a general-practice drill asks: a resume question when there is one. */
export function generalDrillQuestion(plan: CoachPlan): CoachQuestion | undefined {
  return plan.questions.find((q) => q.source === 'strength') ?? plan.questions[1] ?? plan.questions[0];
}
