/**
 * The question planner. Turns a brief + focus into eight ordered questions:
 * about half from the gaps, one from a strength, the rest classics, with
 * tell_me_about_yourself first and time_you_failed last. Deterministic without
 * a key (templatePlan); sharper with one (llmPlan, validated then accepted or
 * discarded in favour of the template).
 */

import { z } from 'zod';
import type { CoachPlan, CoachQuestion, FeatureName } from '@/lib/types';
import type { DocumentBrief } from '@/lib/documents/brief';
import type { PostingRequirement, RequirementKind } from '@/lib/jobs/read-posting';
import { structured, isLlmEnabled, HAIKU_MODEL } from '@/lib/llm';
import { CLASSICS, TIME_YOU_FAILED, pickClassics, type ClassicQuestion } from './classics';
import { PLAN_SYSTEM } from './prompts/plan';
import type { CoachFocus } from './focus';

/** About half of the eight are targeted questions (gaps plus weak features). */
const TARGETED_MAX = 4;

function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'x'
  );
}

function gapText(label: string, kind: RequirementKind | null): string {
  switch (kind) {
    case 'credential':
      return `This role asks for ${label}. Walk me through the closest thing you have done to that.`;
    case 'tool':
      return `How have you used ${label}, or something like it, on real work?`;
    case 'domain':
      return `Tell me about a time you worked in ${label}.`;
    default:
      return `The posting asks for ${label}. Where do you stand on that, and what is the closest experience you can point to?`;
  }
}

function featureText(name: FeatureName, company: string, topUnmetAsk: string | null): string | null {
  switch (name) {
    case 'skills_match':
      return topUnmetAsk
        ? `Walk me through your hands-on experience with ${topUnmetAsk}.`
        : `Walk me through the part of your experience most relevant to this role's day to day.`;
    case 'experience_match':
      return 'Describe the largest or most complex piece of work you have owned end to end.';
    case 'seniority_match':
      return 'Tell me about a time you led something without holding formal authority over the people involved.';
    case 'title_match':
      return 'Your path into this title is not a straight line. How do you frame that move to someone hiring for it?';
    case 'industry_match':
      return `What draws you to ${company}'s space, and what from your background carries into it?`;
    default:
      return null; // education_match and non-controlled features are not askable
  }
}

function classicToQuestion(c: ClassicQuestion): CoachQuestion {
  return { id: c.id, text: c.text, source: 'classic', targets: null, competency: null, expectStory: c.expectStory };
}

function interleave<T>(a: T[], b: T[]): T[] {
  const out: T[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (i < a.length) out.push(a[i]);
    if (i < b.length) out.push(b[i]);
  }
  return out;
}

function snapshot(brief: DocumentBrief, focus: CoachFocus): CoachPlan['briefSnapshot'] {
  return {
    jobTitle: brief.role.title,
    company: brief.role.company,
    gapLabels: focus.gaps.map((r) => r.label),
    strengthLabels: focus.strengths.map((r) => r.label),
  };
}

/** The deterministic plan. No key needed; produced for any scored job. */
export function templatePlan(brief: DocumentBrief, focus: CoachFocus, seed: number): CoachPlan {
  const kindByLabel = new Map<string, RequirementKind>(brief.fit.asks.map((a) => [a.label, a.kind]));
  const topUnmetAsk = focus.gaps[0]?.label ?? null;

  const gapQuestions: CoachQuestion[] = focus.gaps.map((row) => ({
    id: `gap:${slug(row.label)}`,
    text: gapText(row.label, kindByLabel.get(row.label) ?? null),
    source: 'gap',
    targets: row.label,
    competency: null,
    expectStory: true,
  }));

  const featureQuestions: CoachQuestion[] = [];
  for (const wf of focus.weakFeatures) {
    if (gapQuestions.length + featureQuestions.length >= TARGETED_MAX) break;
    const text = featureText(wf.name, brief.role.company, topUnmetAsk);
    if (!text) continue;
    featureQuestions.push({
      id: `feature:${wf.name}`,
      text,
      source: 'gap',
      targets: wf.label,
      competency: null,
      expectStory: true,
    });
  }

  const targeted = [...gapQuestions, ...featureQuestions].slice(0, TARGETED_MAX);

  const firstStrength = focus.strengths[0] ?? null;
  const strengthQuestion: CoachQuestion | null = firstStrength
    ? {
        id: `strength:${slug(firstStrength.label)}`,
        text: `Tell me about the work behind ${firstStrength.label}.`,
        source: 'strength',
        targets: firstStrength.label,
        competency: null,
        expectStory: true,
      }
    : null;

  const classicsCount = Math.max(0, 8 - targeted.length - (strengthQuestion ? 1 : 0));
  let classics = pickClassics(classicsCount, seed);
  // Guarantee time_you_failed is present so it can close the session.
  if (classicsCount >= 2 && !classics.some((c) => c.id === TIME_YOU_FAILED.id)) {
    classics = [...classics.slice(0, classicsCount - 1), TIME_YOU_FAILED];
  }

  const first = classics[0] ? [classicToQuestion(classics[0])] : [];
  const last = classics.some((c) => c.id === TIME_YOU_FAILED.id)
    ? [classicToQuestion(TIME_YOU_FAILED)]
    : [];
  const middle = classics
    .filter((c) => c.id !== 'tell_me_about_yourself' && c.id !== TIME_YOU_FAILED.id)
    .map(classicToQuestion);

  const questions: CoachQuestion[] = [
    ...first,
    ...interleave(targeted, strengthQuestion ? [strengthQuestion] : []),
    ...middle,
    ...last,
  ];

  return { questions, briefSnapshot: snapshot(brief, focus), generatedBy: 'template', createdAt: new Date().toISOString() };
}

/**
 * A plan is valid when it is eight questions, targets at least three listed
 * gaps by name, targets a strength, and includes at least three classics. The
 * LLM plan is held to this; when it misses, the template is used instead.
 */
export function validatePlan(questions: CoachQuestion[], focus: CoachFocus): boolean {
  if (questions.length !== 8) return false;
  const gapLabels = new Set(focus.gaps.map((g) => g.label));
  const gapTargeted = questions.filter(
    (q) => q.source === 'gap' && q.targets !== null && gapLabels.has(q.targets),
  ).length;
  if (gapTargeted < 3) return false;
  if (!questions.some((q) => q.source === 'strength')) return false;
  if (questions.filter((q) => q.source === 'classic').length < 3) return false;
  return true;
}

const PlanQuestionsSchema = z.object({
  questions: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      source: z.enum(['gap', 'strength', 'classic']),
      targets: z.string().nullable(),
      competency: z.string().nullable(),
      expectStory: z.boolean(),
    }),
  ),
});

function buildPlanPrompt(brief: DocumentBrief, focus: CoachFocus): string {
  const c = brief.candidate;
  const lines: (string | null)[] = [
    `ROLE: ${brief.role.title} at ${brief.role.company}`,
    brief.role.synopsis ? `SYNOPSIS: ${brief.role.synopsis}` : null,
    '',
    'GAPS (unmet asks; target at least three by exact label):',
    ...(focus.gaps.length ? focus.gaps.map((g) => `- ${g.label}`) : ['- (none stated)']),
    '',
    'STRENGTHS (met asks; target exactly one by exact label):',
    ...(focus.strengths.length ? focus.strengths.map((s) => `- ${s.label}`) : ['- (none stated)']),
    focus.weakFeatures.length
      ? `\nWEAK DIMENSIONS (lean here if gaps run short): ${focus.weakFeatures
          .map((w) => `${w.label} (${Math.round(w.value * 100)}%)`)
          .join(', ')}`
      : null,
    '',
    'CANDIDATE:',
    c.titles.length ? `- Recent titles: ${c.titles.slice(0, 3).join(', ')}` : null,
    c.years_experience != null ? `- Years of experience: ${c.years_experience}` : null,
    c.seniority ? `- Seniority: ${c.seniority}` : null,
    c.skills.length ? `- Skills: ${c.skills.slice(0, 15).join(', ')}` : null,
    c.industries.length ? `- Industries: ${c.industries.slice(0, 5).join(', ')}` : null,
    '',
    'CLASSIC QUESTIONS (use exactly three, verbatim, source "classic", targets null):',
    ...CLASSICS.map((cl) => `- ${cl.text}`),
  ];
  return lines.filter((l): l is string => l !== null).join('\n');
}

async function llmPlan(brief: DocumentBrief, focus: CoachFocus): Promise<CoachPlan | null> {
  const result = await structured({
    schema: PlanQuestionsSchema,
    system: PLAN_SYSTEM,
    prompt: buildPlanPrompt(brief, focus),
    model: HAIKU_MODEL,
    temperature: 0.3,
    label: 'coach-plan',
  });
  if (!result) return null;
  return { questions: result.questions, briefSnapshot: snapshot(brief, focus), generatedBy: 'llm', createdAt: new Date().toISOString() };
}

function seedFrom(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** The entry point: an LLM plan when one is available and valid, else the template. */
export async function buildPlan(brief: DocumentBrief, focus: CoachFocus): Promise<CoachPlan> {
  if (isLlmEnabled()) {
    const llm = await llmPlan(brief, focus);
    if (llm && validatePlan(llm.questions, focus)) return llm;
  }
  return templatePlan(brief, focus, seedFrom(brief.role.jobId));
}
