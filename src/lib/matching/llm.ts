/**
 * Cold-start scoring via Claude.
 *
 * Guarded: returns null when no API key is configured or the call fails, and
 * the caller falls back to the deterministic heuristic. Never throws.
 */

import { z } from 'zod';
import { isLlmEnabled, MATCH_LLM_MODEL, structured } from '@/lib/llm';
import type { IngestedJob, Job, MatchProfile } from '@/lib/types';

const MatchSchema = z.object({
  score: z
    .number()
    .describe('Match percentage from 0 to 100 for how well this job fits the candidate'),
  reasoning: z
    .string()
    .describe('One or two sentences, addressed to the candidate, explaining the score'),
});

const SYSTEM = `You score how well a job listing fits a specific candidate.

You are given the candidate's stated preferences (which they filled in themselves)
and structured signal parsed from their resume, plus one job listing.

Scoring guidance:
- 85-100: title, seniority, and skills all line up and nothing conflicts.
- 65-84: clearly relevant, with one meaningful gap (comp, location, or seniority).
- 40-64: adjacent — plausible but a stretch on more than one axis.
- 0-39: wrong role, wrong level, or it violates a stated deal-breaker.

Weigh the candidate's own stated preferences above resume inference; the resume
tells you what they can do, the preferences tell you what they want next.
A stated deal-breaker that the listing clearly triggers should cap the score below 30.
Be decisive — do not cluster everything around 50. Write the reasoning directly to
the candidate ("Matches your target title but pays below your floor"), never
mention that you are an AI or describe your process.`;

function describeProfile({ profile, resume }: MatchProfile): string {
  const lines = [
    `Target titles: ${profile.target_titles.join(', ') || 'not specified'}`,
    `Seniority wanted: ${profile.seniority.join(', ') || 'not specified'}`,
    `Industries: ${profile.industries.join(', ') || 'not specified'}`,
    `Locations: ${profile.locations.join(', ') || 'not specified'}`,
    `Work mode: ${profile.remote_modes.join(', ') || 'not specified'}`,
    `Minimum salary: ${
      profile.min_salary ? `${profile.min_salary} ${profile.salary_currency}` : 'not specified'
    }`,
    `Company size preference: ${profile.company_sizes.join(', ') || 'not specified'}`,
    `Deal-breakers: ${profile.dealbreakers.join(', ') || 'none'}`,
  ];

  if (resume) {
    lines.push(
      '',
      'From their resume:',
      `Years of experience: ${resume.years_experience ?? 'unknown'}`,
      `Seniority: ${resume.seniority ?? 'unknown'}`,
      `Past titles: ${resume.titles.slice(0, 8).join(', ') || 'unknown'}`,
      `Skills: ${resume.skills.slice(0, 30).join(', ') || 'unknown'}`,
      `Industries: ${resume.industries.join(', ') || 'unknown'}`,
    );
  }

  return lines.join('\n');
}

function describeJob(job: Pick<Job | IngestedJob,
  'title' | 'company' | 'location' | 'remote_mode' | 'salary_min' | 'salary_max' |
  'salary_currency' | 'description'
>): string {
  const salary =
    job.salary_min || job.salary_max
      ? `${job.salary_min ?? '?'}-${job.salary_max ?? '?'} ${job.salary_currency ?? ''}`.trim()
      : 'not listed';

  return [
    `Title: ${job.title}`,
    `Company: ${job.company}`,
    `Location: ${job.location ?? 'not listed'}`,
    `Work mode: ${job.remote_mode ?? 'not listed'}`,
    `Salary: ${salary}`,
    '',
    'Description:',
    (job.description ?? '(no description provided)').slice(0, 4000),
  ].join('\n');
}

export async function scoreJobWithLlm(
  job: Parameters<typeof describeJob>[0],
  matchProfile: MatchProfile,
): Promise<{ score: number; reasoning: string; model: string } | null> {
  if (!isLlmEnabled()) return null;

  const result = await structured({
    schema: MatchSchema,
    system: SYSTEM,
    prompt: `## Candidate\n${describeProfile(matchProfile)}\n\n## Job listing\n${describeJob(job)}`,
    effort: 'low',
    maxTokens: 2048,
    label: 'match-score',
    model: MATCH_LLM_MODEL,
  });

  if (!result) return null;

  return {
    score: Math.max(0, Math.min(100, Math.round(result.score))),
    reasoning: result.reasoning,
    model: MATCH_LLM_MODEL,
  };
}
