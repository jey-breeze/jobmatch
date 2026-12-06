/**
 * The posting's stated asks, checked against the resume — shared by the
 * decision card and the scorer.
 *
 * This used to live only in the card (src/app/feed/decision-card.ts), which
 * meant the checklist and the score were computed by different code that
 * never talked to each other. A job could show "4 of 10 met" beside a score of
 * 90, because the score had no idea the checklist existed. Both now read the
 * same rows from here, so they cannot disagree.
 *
 * Pure: no I/O, no JSX.
 */

import { AREA_LABELS, areaFromTitle, yearsToward, type ExperienceArea } from '@/lib/experience-areas';
import type { PostingRequirement } from '@/lib/jobs/read-posting';
import type { RequirementVerdict } from '@/lib/types';
import {
  candidateDegrees,
  degreeRow,
  isWorkAuthorization,
  parseDegreeAsk,
  type DegreeComparison,
  type ResumeDegree,
} from './degrees';
import { sponsorshipRow } from './sponsorship';

export type RequirementStatus = 'met' | 'unmet' | 'unknown';

export interface RequirementRow {
  label: string;
  status: RequirementStatus;
  /** Why we said that, in the user's terms. Omitted when it adds nothing. */
  reason?: string;
  /**
   * Degree rows only: the posting's ask against the resume degree it was
   * judged on, level and specialty separately, so the card can show which
   * part matched.
   */
  degree?: DegreeComparison;
}

/** What the resume brings, for comparison. Only the fields requirements read. */
export interface CandidateProfile {
  yearsExperience: number | null;
  educationLevel: string | null;
  /** Years split by kind of work — see ResumeSignal.experience_areas. */
  experienceAreas?: { area: string; years: number }[];
  /**
   * The resume's full text, lowercased.
   *
   * Searched rather than the parsed `skills` array, which caps at 15 entries.
   * A posting asking for NetSuite should find it in the third bullet of a role
   * from 2019 even though it never made the top-15 list.
   */
  resumeText?: string | null;
  /**
   * Subjects of the resume's degrees ("political science"). Read from
   * `resumeText` when not given, so callers needn't compute it.
   */
  degreeFields?: string[];
  /**
   * The resume's degrees, each with its level, subject and whether it's
   * finished. Read from `resumeText` when not given.
   */
  degrees?: ResumeDegree[];
  /**
   * The reader's answer to "Will you now or in the future need visa
   * sponsorship?" (Settings → Applications); null when unanswered. Only the
   * card's sponsorship row reads it, never the score.
   */
  needsSponsorship?: boolean | null;
}

/**
 * What the posting states about itself that requirements read. A structural
 * subset of the feed's StatedFacts, so the card passes its facts straight in
 * and the scorer builds one from the job row.
 */
export interface RequirementFacts {
  educationLevel: string | null;
  educationEquivalentOk: boolean;
  yearsExperienceMin: number | null;
  employmentType?: string | null;
  sponsorship?: string | null;
  /**
   * The job's title. A years ask that names no field is checked against the
   * field the title points to, the same one the score's experience factor
   * uses (scopedExperienceFit), so the row and the bar can't disagree.
   */
  jobTitle?: string | null;
}

/**
 * Years the resume shows in a particular area, or null when it cannot say.
 *
 * Null is a real answer and matters: it means "we cannot tell whether your
 * years are the right years", which is the state that used to be reported as
 * "met, your resume shows 6" against a posting wanting six years of finance
 * from someone with three.
 */
export function yearsInArea(
  candidate: CandidateProfile,
  area: string | null,
): { years: number; exact: boolean } | null {
  // Shared with the scorer (scopedExperienceFit) so the card and the score
  // cannot disagree about how many years count toward an ask.
  return yearsToward(candidate.experienceAreas, candidate.yearsExperience, area);
}

const EDUCATION_LABEL: Record<string, string> = {
  highschool: 'High school',
  associates: "Associate's",
  bachelors: "Bachelor's",
  masters: "Master's",
  phd: 'PhD',
};

const EMPLOYMENT_LABEL: Record<string, string> = {
  full_time: 'Full-time role',
  contract: 'Contract role',
  internship: 'Internship',
  part_time: 'Part-time role',
};

/** The deterministic years row, unless a scoped years ask supersedes it. */
function yearsRow(
  facts: RequirementFacts,
  candidate: CandidateProfile,
  extracted: PostingRequirement[],
): RequirementRow | null {
  // Any years ask the description read supersedes the bare number the
  // deterministic extractor pulled out. A scoped one can be checked properly;
  // an unscoped one is the same ask, and showing both put "10+ years
  // experience" on the card twice and counted it twice in the score.
  const readYears = extracted.find((r) => r.kind === 'credential' && r.years !== null);
  if (readYears || facts.yearsExperienceMin === null || facts.yearsExperienceMin <= 0) {
    return null;
  }

  const asked = facts.yearsExperienceMin;
  return yearsCheck(`${asked}+ years experience`, asked, null, false, candidate, facts.jobTitle);
}

/** Words that make a years ask mean "in this kind of work", not "any work". */
const RELEVANT_YEARS = /\b(relevant|related|similar|applicable|comparable)\b/i;

/**
 * A years ask checked against the right years.
 *
 * The field is the one the posting names, else the one the job title points
 * to: the same choice the score's experience factor makes, so the row and the
 * bar agree. "8+ years relevant experience" used to count every year on the
 * resume, whatever the work, and showed green beside an experience bar of 25.
 *
 * When no field can be found: a "relevant" ask is unclear, since we can't
 * tell which years count; a plain one counts them all.
 */
function yearsCheck(
  label: string,
  asked: number,
  namedArea: string | null,
  relevant: boolean,
  candidate: CandidateProfile,
  jobTitle: string | null | undefined,
): RequirementRow {
  const area = namedArea ?? (jobTitle ? areaFromTitle(jobTitle) : null);
  const areaName = area ? AREA_LABELS[area as ExperienceArea] ?? area : null;

  if (area) {
    const found = yearsToward(candidate.experienceAreas, candidate.yearsExperience, area);
    if (found !== null) {
      return {
        label,
        status: found.years >= asked ? 'met' : 'unmet',
        reason: found.exact
          ? `your resume shows ${found.years} in ${areaName}`
          : `your resume shows ${found.years} in work related to ${areaName}`,
      };
    }
    // No per-field split on this resume. A named field or a "relevant" ask
    // can't be answered; a plain one falls back to the total, as the score does.
    if (namedArea || relevant) {
      return { label, status: 'unknown', reason: `we cannot tell how much of your experience is ${areaName}` };
    }
  } else if (relevant) {
    return {
      label,
      status: 'unknown',
      reason: "the posting doesn't say which field, so we can't tell how much of your experience counts",
    };
  }

  const has = candidate.yearsExperience;
  return {
    label,
    status: has === null ? 'unknown' : has >= asked ? 'met' : 'unmet',
    reason: has === null ? 'we could not read years of experience from your resume' : `your resume shows ${has}`,
  };
}

function educationRow(facts: RequirementFacts, candidate: CandidateProfile): RequirementRow | null {
  if (!facts.educationLevel) return null;
  const label = EDUCATION_LABEL[facts.educationLevel] ?? facts.educationLevel;
  // The bare level the posting states: no subject to check, but the same
  // rules as any degree row (finished degrees only, shown against yours).
  return degreeRow(
    facts.educationEquivalentOk ? `${label} or equivalent` : label,
    { level: facts.educationLevel, fields: [], relatedOk: false, equivalentOk: facts.educationEquivalentOk },
    degreesOf(candidate),
  );
}

/** The candidate's degrees, read from the resume text when not given. */
function degreesOf(candidate: CandidateProfile): ResumeDegree[] {
  return candidate.degrees ?? candidateDegrees(candidate.resumeText, candidate.educationLevel);
}

/**
 * The posting's stated asks, checked against the resume, for display.
 *
 * Source order is preserved and unmet rows are never regrouped to the top —
 * the handoff locks that, and the reasoning holds: the list reads as the
 * posting's own sequence, not as a scorecard sorted to flatter or alarm.
 *
 * Only rows with a real basis appear. A posting silent on education produces
 * no education row, because "no degree required" and "did not say" are
 * different claims and only one of them is true. `unknown` is reserved for
 * asks the posting DID state that the resume cannot answer.
 *
 * Rows extracted from the description by `readPosting` are appended after the
 * deterministic ones, so the facts we are certain of lead.
 */
export function requirementRows(
  facts: RequirementFacts | null,
  candidate: CandidateProfile,
  extracted: PostingRequirement[] = [],
  verdicts: readonly RequirementVerdict[] = [],
): RequirementRow[] {
  if (!facts) return [];
  const rows: RequirementRow[] = [];

  const years = yearsRow(facts, candidate, extracted);
  if (years) rows.push(years);

  // One degree row, not two: when the read found a degree ask, it carries the
  // level AND the subject, so the bare level row would repeat it.
  const education = hasDegreeAsk(extracted) ? null : educationRow(facts, candidate);
  if (education) rows.push(education);

  const internship = internshipRow(facts, candidate);
  if (internship) {
    rows.push(internship);
  } else if (facts.employmentType && facts.employmentType !== 'unstated') {
    rows.push({
      label: EMPLOYMENT_LABEL[facts.employmentType] ?? facts.employmentType,
      status: 'met',
    });
  }

  // This compared against 'none', a value `jobs.sponsorship` never holds
  // (it's offered, not_offered or unstated), so the row never showed on any
  // card. sponsorshipRow reads the real values, and the reader's own answer.
  const sponsorship = sponsorshipRow(facts.sponsorship, candidate.needsSponsorship);
  if (sponsorship) rows.push(sponsorship);

  return [
    ...rows,
    ...extractedRows(extracted, candidate, verdicts, facts.educationEquivalentOk, facts.jobTitle ?? null),
  ];
}

/** Whether the posting read found a degree requirement. */
function hasDegreeAsk(extracted: readonly PostingRequirement[]): boolean {
  return extracted.some((r) => !(r.kind === 'credential' && r.years !== null) && parseDegreeAsk(r.label) !== null);
}

/**
 * An internship for someone with years of experience is not a fit, whatever
 * else matches: it's aimed at students. Only when the posting itself doesn't
 * ask for experience, because a posting that says "internship" AND "3+ years"
 * was almost certainly mislabelled from a passing mention.
 */
function internshipRow(facts: RequirementFacts, candidate: CandidateProfile): RequirementRow | null {
  if (facts.employmentType !== 'internship') return null;
  if (candidate.yearsExperience === null || candidate.yearsExperience < 3) return null;
  if (facts.yearsExperienceMin !== null && facts.yearsExperienceMin > 1) return null;
  return {
    label: 'Internship',
    status: 'unmet',
    reason: `aimed at students; your resume shows ${candidate.yearsExperience} years`,
  };
}

/**
 * Only the rows that describe the candidate's qualifications — the ones the
 * score should weigh.
 *
 * Employment type and sponsorship are left out on purpose. "Full-time role" is
 * always shown as met, and counting it would hand every posting a free point;
 * the sponsorship row is a question about the reader's paperwork, not their
 * fit, and is already handled as a deal-breaker. Work-authorization asks the
 * posting read found are left out for the same reason. The one employment row
 * that does count is an internship offered to an experienced candidate.
 */
export function qualificationRows(
  facts: RequirementFacts | null,
  candidate: CandidateProfile,
  extracted: PostingRequirement[] = [],
  verdicts: readonly RequirementVerdict[] = [],
): RequirementRow[] {
  if (!facts && extracted.length === 0) return [];
  const rows: RequirementRow[] = [];
  if (facts) {
    const years = yearsRow(facts, candidate, extracted);
    if (years) rows.push(years);
    const education = hasDegreeAsk(extracted) ? null : educationRow(facts, candidate);
    if (education) rows.push(education);
    const internship = internshipRow(facts, candidate);
    if (internship) rows.push(internship);
  }
  const fromRead = extractedRows(
    extracted.filter((r) => !isWorkAuthorization(r.label)),
    candidate,
    verdicts,
    facts?.educationEquivalentOk ?? false,
    facts?.jobTitle ?? null,
  );
  return [...rows, ...fromRead];
}

/**
 * Rows from what the description asked for.
 *
 * The kind decides how a miss reads, and that distinction is the whole point:
 *
 *   credential — countable, so it is met or it is not.
 *   domain     — someone who had it would show it through their employers or
 *                titles, so absence is a genuine miss.
 *   tool       — people know tools they never list, so absence is unknown and
 *                the row invites them to add it rather than ruling them out.
 *
 * When an AI verdict exists for a requirement (see judge-requirements.ts), it
 * decides the row instead of word matching. Years asks are the exception:
 * they are countable, so the arithmetic below stays the judge.
 */
function extractedRows(
  extracted: PostingRequirement[],
  candidate: CandidateProfile,
  verdicts: readonly RequirementVerdict[] = [],
  equivalentOk = false,
  jobTitle: string | null = null,
): RequirementRow[] {
  const byLabel = new Map(verdicts.map((v) => [v.label, v]));
  // Read once per call, not per requirement.
  let degrees: ResumeDegree[] | null = null;
  const resumeDegrees = (): ResumeDegree[] => (degrees ??= degreesOf(candidate));
  const text = candidate.resumeText?.toLowerCase() ?? '';
  const mentions = (label: string): boolean => {
    if (!text) return false;
    const words = label
      .toLowerCase()
      .split(/[^a-z0-9+#.]+/)
      .filter((w) => w.length > 2 && !STOP.has(w));
    if (words.length === 0) return false;
    const found = words.filter((w) => text.includes(w)).length;
    // Short asks need every significant word: that keeps "vendor management"
    // from matching a resume that only says "management". Longer asks need
    // three quarters, because one missing filler word used to fail a clear
    // match — "cross-functional leadership and stakeholder alignment" against
    // "led cross-functional teams and stakeholder alignment" lost on the word
    // "leadership" alone. Now that the score reads these rows, that strictness
    // cost real points, not just a red mark on the card.
    return words.length <= 3 ? found === words.length : found / words.length >= 0.75;
  };

  return extracted.map((req) => {
    if (req.kind === 'credential' && req.years !== null) {
      const areaName = req.area ? AREA_LABELS[req.area] : null;
      const relevant = !req.area && RELEVANT_YEARS.test(req.label);
      // Keep the posting's own words when it said "relevant": the card used
      // to rewrite "8+ years relevant experience" as "8+ years experience".
      const label = areaName
        ? `${req.years}+ years in ${areaName}`
        : relevant
          ? req.label
          : `${req.years}+ years experience`;
      return yearsCheck(label, req.years, req.area, relevant, candidate, jobTitle);
    }

    const verdict = byLabel.get(req.label);

    // A degree is checked for level AND subject. The subject read from the
    // resume decides when there is one; the AI verdict only when there isn't,
    // since a quoted line can't overrule what the degree is actually in.
    const ask = parseDegreeAsk(req.label);
    if (ask) {
      const have = resumeDegrees();
      if (have.length === 0 && verdict) return verdictRow(req, verdict);
      return degreeRow(req.label, ask, have, equivalentOk);
    }

    if (verdict) return verdictRow(req, verdict);

    const found = mentions(req.label);
    if (found) return { label: req.label, status: 'met' as const };

    return req.kind === 'domain'
      ? {
          label: req.label,
          status: 'unmet' as const,
          reason: 'nothing on your resume mentions it',
        }
      : {
          label: req.label,
          status: 'unknown' as const,
          reason: 'not on your resume — add it if you have it',
        };
  });
}

/** A row decided by an AI verdict, worded the same way the word-match rows are. */
function verdictRow(req: PostingRequirement, verdict: RequirementVerdict): RequirementRow {
  if (verdict.status === 'met') {
    return verdict.evidence
      ? { label: req.label, status: 'met', reason: `your resume: "${verdict.evidence}"` }
      : { label: req.label, status: 'met' };
  }
  if (verdict.status === 'unmet') {
    return { label: req.label, status: 'unmet', reason: 'nothing on your resume shows it' };
  }
  return { label: req.label, status: 'unknown', reason: 'not on your resume — add it if you have it' };
}

/** Words too common to carry meaning when matching a requirement to a resume. */
const STOP = new Set([
  'and', 'the', 'for', 'with', 'you', 'your', 'our', 'are', 'has', 'have',
  'from', 'that', 'this', 'about', 'into', 'over', 'across', 'using', 'use',
  'experience', 'years', 'strong', 'plus', 'etc',
]);

/** Met count for the section aside. Derived, never stored. */
export function metCount(rows: RequirementRow[]): { met: number; total: number } {
  return { met: rows.filter((r) => r.status === 'met').length, total: rows.length };
}

// ---------------------------------------------------------------- scoring

/** Credit each status earns toward the requirements score. */
const STATUS_CREDIT: Record<RequirementStatus, number> = {
  met: 1,
  // "Not on your resume — add it if you have it." The candidate may well have
  // it, so a thin resume is not punished like a clear miss — but it is not
  // free either, or a posting full of certifications they lack would sail
  // through.
  unknown: 0.5,
  unmet: 0,
};

/**
 * Fewest qualification rows before the requirements score is trusted enough
 * to cap the overall score. One or two rows is too thin a basis to override
 * everything else the scorer knows.
 */
export const MIN_ROWS_FOR_CEILING = 3;

/**
 * Share of the posting's qualifications the resume covers, 0-1, or null when
 * the posting states none we can check.
 *
 * Null, not 0.5, so the caller can tell "nothing to check" apart from "half
 * met" — only the second should cap a score.
 */
export function requirementsFit(rows: RequirementRow[]): number | null {
  if (rows.length === 0) return null;
  const credit = rows.reduce((sum, r) => sum + STATUS_CREDIT[r.status], 0);
  return credit / rows.length;
}

/**
 * The highest score a job may show given how much of what it asks for the
 * candidate meets.
 *
 *   all met -> 100    half -> 65    40% -> 58    a quarter -> 48    none -> 30
 *
 * A job meeting under half its requirements cannot read as a strong match no
 * matter how well the title, pay and location line up — that mismatch is what
 * put "4 of 10 met" beside a 90. Returns 100 (no cap) when there is too little
 * to judge by.
 */
export function requirementsCeiling(rows: RequirementRow[]): number {
  if (rows.length < MIN_ROWS_FOR_CEILING) return 100;
  const fit = requirementsFit(rows);
  if (fit === null) return 100;
  return Math.round(30 + 70 * fit);
}
