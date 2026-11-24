import { z } from 'zod';
import { structured, isLlmEnabled } from '@/lib/llm';
import { SENIORITY_LEVELS, EMPTY_RESUME_SIGNAL, type ResumeSignal } from '@/lib/types';
import { EDUCATION_LEVELS } from '@/lib/education';
import { EXPERIENCE_AREAS } from '@/lib/experience-areas';
import { heuristicParseResume } from './heuristic';
import { locationFromHeader } from './header-location';
import { cleanResumeTitles } from './titles';

/**
 * Exported so the OCR path (resume/ocr.ts) extracts into the exact same shape
 * as the text path. Two schemas would let the two paths drift into producing
 * different signals from the same résumé.
 */
export const resumeSignalSchema = z.object({
  // Size limits are applied in normalizeSignal, not here: the SDK can't send a
  // `.max()` to the model, only enforce it on the reply, so a résumé read into
  // 16 skills used to fail the whole parse and fall back to the heuristic.
  skills: z.array(z.string()).default([]),
  years_experience: z.number().nullable().default(null),
  titles: z.array(z.string()).default([]),
  industries: z.array(z.string()).default([]),
  seniority: z.enum(SENIORITY_LEVELS).nullable().default(null),
  education_level: z.enum(EDUCATION_LEVELS).nullable().default(null),
  location: z.string().nullable().default(null),
  /**
   * Years attributed to each kind of work, rather than one career total.
   *
   * Six years at one employer split three in customer service and three in
   * finance is six years total and three of finance — and a posting asking for
   * six years of finance was being told "met, your résumé shows 6". This is
   * what makes that answerable.
   */
  experience_areas: z
    .array(
      z.object({
        area: z.enum(EXPERIENCE_AREAS),
        years: z.number(),
      }),
    )
    .default([]),
});

const SYSTEM_PROMPT = `You extract structured career signal from raw resume text for a job-matching app.
Only report skills, titles, and industries that are actually present or clearly implied in the text.
Do not fabricate information that is not supported by the text.

"seniority" must be your best single overall assessment of the candidate's current level, chosen from
the given enum — pick the closest match, never invent a level outside it.

"education_level" is the highest degree the résumé shows the candidate has COMPLETED. Return null if
no degree is stated, and never infer one from job titles or seniority. An in-progress or expected
degree does not count as completed.

"experience_areas" splits the career into kinds of work, with the years spent in each. Read it from
the dated roles: someone at one employer from 2018-2021 in customer service and 2021-2024 in finance
has three years of each, not six of either. Pick the closest area from the given list rather than
inventing a label. Years across areas may overlap where a role spanned two, but no single area may
exceed years_experience. Return an empty list rather than guessing when the résumé gives no dates.

"location" is where the CANDIDATE lives, and it comes only from the contact block at the top of the
résumé — the lines with their name, email and phone. Employer addresses, office locations, and the
cities attached to past roles are NOT the candidate's location, even when the résumé lists only one
city. Many résumés give no location at all; when the contact block does not state one, return null.
Returning null is always correct there — a guessed city silently filters the user's job search to the
wrong part of the country.

"titles" are job titles only, exactly as a job posting would name the role: no dates, no employer
names, and never a certificate, course, degree or award.

Return at most 15 skills, 8 titles and 8 industries — the most significant ones, strongest first.
Nothing downstream reads past those, so extra entries only cost the user waiting time. If the résumé
gives no signal for a field, return an empty array (or null for years_experience/seniority/location).`;

/**
 * Turns raw resume text into a structured `ResumeSignal`.
 *
 * Tries the guarded Claude call first (skipped entirely when `ANTHROPIC_API_KEY`
 * is absent); falls back to a deterministic heuristic parser when the LLM is
 * disabled, refuses, or errors. Never throws.
 */
export async function parseResumeText(
  text: string,
): Promise<{ signal: ResumeSignal; source: 'llm' | 'heuristic' }> {
  const trimmed = typeof text === 'string' ? text.trim() : '';

  if (!trimmed) {
    return { signal: { ...EMPTY_RESUME_SIGNAL }, source: 'heuristic' };
  }

  if (isLlmEnabled()) {
    const result = await structured({
      schema: resumeSignalSchema,
      system: SYSTEM_PROMPT,
      prompt: `Resume text:\n\n${trimmed.slice(0, 20_000)}`,
      
      label: 'resume-parse',
    });

    if (result) {
      const signal = normalizeSignal(result);
      // The prompt asks for the header only; this enforces it. The model finds
      // a city on any résumé, and when the header has none it reaches into the
      // work history — see header-location.ts. The scanned-PDF path in ocr.ts
      // has no extracted text to check against, so there the prompt stands
      // alone.
      return {
        signal: { ...signal, location: locationFromHeader(trimmed, signal.location) },
        source: 'llm',
      };
    }
  }

  return { signal: heuristicParseResume(trimmed), source: 'heuristic' };
}

/** Shared with the OCR path so both produce an identical ResumeSignal shape. */
export function normalizeSignal(parsed: z.infer<typeof resumeSignalSchema>): ResumeSignal {
  return {
    skills: parsed.skills.slice(0, 15),
    years_experience: parsed.years_experience,
    titles: cleanResumeTitles(parsed.titles).slice(0, 8),
    industries: parsed.industries.slice(0, 8),
    seniority: parsed.seniority,
    education_level: parsed.education_level,
    location: parsed.location,
    experience_areas: parsed.experience_areas.slice(0, 6),
  };
}
