/**
 * The brief: everything the resume and cover-letter builder needs about one
 * (person, role) pair, assembled once.
 *
 * This is the contract between Weavio and the builder. It exists so the builder
 * is written against a defined shape rather than reaching into `jobs`,
 * `resumes`, `profiles` and `job_matches` itself and forming its own opinion
 * about, say, whether five years in finance counts. Weavio already answers that
 * — on the decision card, tested — and the builder must give the same answer or
 * the product contradicts itself between two screens.
 *
 * So nothing here is re-derived. `requirementRows` is the same function the
 * card renders, and the merged resume signal is the same one scoring reads.
 *
 * Pure assembly: no database, no network. Callers fetch, this composes.
 */

import type { ResumeSignal, FeatureName } from '@/lib/types';
import type { PostingRequirement } from '@/lib/jobs/read-posting';
import { postingRequirementsFrom } from '@/lib/matching/features';
import type { RequirementRow } from '@/app/feed/decision-card';

/**
 * The match features a candidate can actually move — by tailoring a resume or
 * by choosing where to apply — paired with the human phrase used when we
 * surface the gap. Location, salary, remote, company size and recency are left
 * out on purpose: they are properties of the posting, not things practice or a
 * rewrite can change. Shared by the resume tailor and the interview coach so
 * both draw the "what can you actually improve" line in the same place.
 */
export const CANDIDATE_CONTROLLED_FEATURES: Partial<Record<FeatureName, string>> = {
  title_match: 'title alignment',
  skills_match: 'skills coverage',
  experience_match: 'relevant experience',
  seniority_match: 'seniority',
  industry_match: 'industry fit',
  education_match: 'education',
};

/** The role, as the posting states it. Never our inference about it. */
export interface BriefRole {
  jobId: string;
  title: string;
  company: string;
  location: string | null;
  remoteMode: string | null;
  seniorityLevel: string | null;
  employmentType: string | null;
  url: string | null;
  postedAt: string | null;
  /** One or two sentences from `readPosting`, null until the job is read. */
  synopsis: string | null;
  /**
   * A bounded slice of the posting's own prose.
   *
   * A cover letter has to sound like it answers THIS posting, which needs the
   * employer's own words — the requirement labels alone produce a letter that
   * could be sent anywhere. Bounded because the full description averages 3.5k
   * characters and the tail is usually EEO boilerplate.
   */
  descriptionExcerpt: string | null;
}

/** How this person lines up against it — Weavio's answer, not a fresh one. */
export interface BriefFit {
  /** What the posting asks for, in its own terms. */
  asks: PostingRequirement[];
  /** Met / unmet / unknown per ask, exactly as the decision card shows it. */
  rows: RequirementRow[];
  /** The match score, so the builder can tell a stretch from a shoo-in. */
  score: number | null;
}

export interface DocumentBrief {
  /** The parse with the user's corrections applied — never the raw parse. */
  candidate: ResumeSignal;
  role: BriefRole;
  fit: BriefFit;
}

/**
 * How much of the description to carry.
 *
 * 4,000 characters is a little over 800 tokens at this corpus's measured 4.73
 * chars/token, and covers the responsibilities and requirements sections of
 * all but the longest postings. Descriptions are capped at 8,000 at ingest.
 */
export const DESCRIPTION_EXCERPT_CHARS = 4_000;

export function excerptDescription(description: string | null): string | null {
  if (!description) return null;
  const text = description.trim();
  if (text.length === 0) return null;
  return text.length <= DESCRIPTION_EXCERPT_CHARS
    ? text
    : text.slice(0, DESCRIPTION_EXCERPT_CHARS);
}

/**
 * The posting's requirements as prompt lines, one per ask, or null when there
 * are none.
 *
 * `jobs.requirements` is the list the posting reader stored (see
 * read-posting.ts), not text. The tailor, cover letter builder and bullet
 * refiner each checked `typeof job.requirements === 'string'`, which a list
 * never is, so the "Key Requirements" section of every prompt was empty and
 * no tailored document was ever written against them. Reading through
 * postingRequirementsFrom, the same parser scoring uses, also drops any
 * malformed entry rather than printing it.
 */
export function requirementsForPrompt(requirements: unknown): string | null {
  const labels = postingRequirementsFrom(requirements)
    .map((r) => r.label.trim())
    .filter((label) => label.length > 0);
  return labels.length > 0 ? labels.map((label) => `- ${label}`).join('\n') : null;
}

export function buildBrief(input: {
  candidate: ResumeSignal;
  role: Omit<BriefRole, 'descriptionExcerpt'> & { description?: string | null };
  asks: PostingRequirement[];
  rows: RequirementRow[];
  score: number | null;
}): DocumentBrief {
  const { description, ...role } = input.role;
  return {
    candidate: input.candidate,
    role: { ...role, descriptionExcerpt: excerptDescription(description ?? null) },
    fit: { asks: input.asks, rows: input.rows, score: input.score },
  };
}

/**
 * The asks this person does not meet.
 *
 * The most useful thing in the brief for a cover letter: a letter that ignores
 * the gap reads as though it was not read, and a letter that addresses it is
 * the only reason to write one by hand. Unknown is excluded — we could not
 * check it, which is not the same as failing it, and a letter apologising for
 * something the person may well have would be worse than silence.
 */
export function gaps(fit: BriefFit): RequirementRow[] {
  return fit.rows.filter((row) => row.status === 'unmet');
}

/** The asks this person clearly meets — the letter's evidence. */
export function strengths(fit: BriefFit): RequirementRow[] {
  return fit.rows.filter((row) => row.status === 'met');
}
