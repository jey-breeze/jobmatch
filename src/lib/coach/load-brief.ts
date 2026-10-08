import 'server-only';

/**
 * Loads everything a coach session needs for one (user, job) and returns the
 * same DocumentBrief the résumé builder is written against, plus the ranked
 * focus. It forms no new opinion about fit: the requirement rows come from the
 * decision card's own requirementRows, against the active parsed résumé the
 * feed uses, so a requirement the card calls unmet is the one the coach drills.
 * No LLM work happens here.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { ResumeSignal, MatchResult } from '@/lib/types';
import type { PostingRequirement } from '@/lib/jobs/read-posting';
import { mergeSignal, readOverrides } from '@/lib/resume/signal-merge';
import { requirementRows, type CandidateProfile } from '@/app/feed/decision-card';
import type { StatedFacts } from '@/app/feed/actions';
import { buildBrief, type DocumentBrief } from '@/lib/documents/brief';
import { coachFocus, type CoachFocus } from './focus';

export interface CoachBrief {
  brief: DocumentBrief;
  focus: CoachFocus;
  job: { id: string; title: string; company: string };
  score: number | null;
  /** The résumé raw text, so the scoring pass can hold rewrites to the
   *  candidate's own material without a second fetch. */
  resumeText: string;
}

export interface CoachBriefError {
  error: string;
}

/**
 * The candidate side alone: the active parsed résumé with the user's
 * corrections applied, plus its raw text. A job's brief is built on it, and a
 * general practice session (no job) uses it on its own.
 */
export async function loadCandidate(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<{ signal: ResumeSignal; resumeText: string | null } | CoachBriefError> {
  const [resumeRow, profileRow] = await Promise.all([
    // The active, parsed résumé — the same one the feed's decision card checks
    // against, so the coach and the card never disagree about a requirement.
    supabase
      .from('resumes')
      .select('parsed, raw_text, parse_status')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),

    supabase.from('profiles').select('resume_overrides').eq('id', userId).maybeSingle(),
  ]);

  const resume = resumeRow.data;
  if (!resume) {
    return { error: 'No resume found. Upload one in Settings → Resume before practicing.' };
  }
  if (resume.parse_status !== 'parsed' || !resume.parsed || typeof resume.parsed !== 'object') {
    return {
      error:
        resume.parse_status === 'pending'
          ? 'Your resume is still being read. Try again in a moment.'
          : 'We could not read your resume. Re-upload it in Settings → Resume.',
    };
  }

  // Corrections from Settings win over the parse, exactly as the feed does it.
  const signal: ResumeSignal = mergeSignal(
    resume.parsed as Partial<ResumeSignal>,
    readOverrides(profileRow.data?.resume_overrides),
  );
  return { signal, resumeText: resume.raw_text ?? null };
}

export async function loadCoachBrief(
  supabase: SupabaseClient<Database>,
  userId: string,
  jobId: string,
): Promise<CoachBrief | CoachBriefError> {
  const [jobRow, matchRow, loaded] = await Promise.all([
    supabase
      .from('jobs')
      .select(
        'title, company, location, remote_mode, seniority_level, employment_type, url, posted_at, synopsis, description, requirements, education_level, education_equivalent_ok, years_experience_min, sponsorship, travel_required, dealbreaker_flags',
      )
      .eq('id', jobId)
      .maybeSingle(),

    supabase
      .from('job_matches')
      .select('score, signals')
      .eq('user_id', userId)
      .eq('job_id', jobId)
      .maybeSingle(),

    loadCandidate(supabase, userId),
  ]);

  if (!jobRow.data) return { error: 'Job not found.' };
  if ('error' in loaded) return loaded;
  const { signal, resumeText } = loaded;

  const job = jobRow.data;
  const match = matchRow.data;

  const requirements = (job.requirements as unknown as PostingRequirement[]) ?? [];

  // Candidate + facts assembled exactly as feed/page.tsx and getJobDetail do,
  // so requirementRows returns the same met/unmet the card renders.
  const candidate: CandidateProfile = {
    yearsExperience: signal.years_experience,
    educationLevel: signal.education_level,
    experienceAreas: signal.experience_areas,
    resumeText,
  };

  const facts: StatedFacts = {
    seniorityLevel: job.seniority_level,
    educationLevel: job.education_level,
    educationEquivalentOk: job.education_equivalent_ok,
    yearsExperienceMin: job.years_experience_min,
    employmentType: job.employment_type,
    sponsorship: job.sponsorship,
    travelRequired: job.travel_required,
    dealbreakerFlags: job.dealbreaker_flags ?? [],
  };

  const rows = requirementRows(facts, candidate, requirements);
  const score = match?.score ?? null;

  const brief = buildBrief({
    candidate: signal,
    role: {
      jobId,
      title: job.title,
      company: job.company,
      location: job.location,
      remoteMode: job.remote_mode,
      seniorityLevel: job.seniority_level,
      employmentType: job.employment_type,
      url: job.url,
      postedAt: job.posted_at,
      synopsis: job.synopsis,
      description: job.description,
    },
    asks: requirements,
    rows,
    score,
  });

  const features = (match?.signals as unknown as MatchResult['signals'] | null)?.features ?? null;
  const focus = coachFocus(brief, features);

  return {
    brief,
    focus,
    job: { id: jobId, title: job.title, company: job.company },
    score,
    resumeText: resumeText ?? '',
  };
}
