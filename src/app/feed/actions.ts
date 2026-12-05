'use server';

import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import type { PostingRequirement } from '@/lib/jobs/read-posting';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { applyDecisionLearning, applyDecisionsLearning } from '@/lib/matching/learning';
import { scoreNewJobsForUser } from '@/lib/matching/score';
import { seedTrackerForDecision, stagesClearedBy, type ClearableStatus } from '@/lib/tracker/seed';
import { MAX_PENDING_APPLIES } from '@/lib/apply-check';
import { pageTimer } from '@/lib/timing';
import { manualJob } from '@/lib/ext/job-edits';
import { saveCapture } from '@/lib/ext/save-capture';
import { editableJob, editSavedJob, type EditableJob } from '@/lib/ext/edit-job';
import { trackJob, type TrackStage } from '@/lib/ext/track';
import { isDenyReason, type DecisionAction, type MatchResult, type RequirementVerdict } from '@/lib/types';

export interface RecordDecisionResult {
  error: string | null;
}

/**
 * Records a decision against a job and lets the learning layer react to it.
 *
 * `decisions` is append-only (see CLAUDE.md) — this always INSERTs, never
 * updates or deletes a prior row for the same job.
 */
export async function recordDecision(
  jobId: string,
  action: DecisionAction,
  reasonTags: string[],
  notes: string,
): Promise<RecordDecisionResult> {
  if (!jobId) return { error: 'Missing job id.' };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: 'You must be signed in to do that.' };
  }

  const cleanTags = [...new Set(reasonTags.map((t) => t.trim()).filter(Boolean))];
  const cleanNotes = notes.trim();

  const { error: insertError } = await supabase.from('decisions').insert({
    user_id: user.id,
    job_id: jobId,
    action,
    reason_tags: cleanTags,
    notes: cleanNotes.length > 0 ? cleanNotes : null,
  });

  if (insertError) {
    return { error: `Failed to record decision: ${insertError.message}` };
  }

  try {
    await applyDecisionLearning(supabase, user.id, jobId, action, cleanTags.filter(isDenyReason));
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Failed to update the learning model.',
    };
  }

  await seedTrackerFromDecision(supabase, user.id, jobId, action);

  revalidatePath('/feed');
  revalidatePath('/tracker');
  return { error: null };
}

export interface DenyJobsResult {
  error: string | null;
  /** How many jobs were denied. */
  denied: number;
}

/** Most jobs one bulk deny takes: a page of the feed with its grouped listings. */
const MAX_BULK_DENY = 200;
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Denies several jobs at once, with the same optional reasons for all of them.
 *
 * One `decisions` row per job (the log stays append-only), then one learning
 * pass and one rescore for the lot, rather than a rescore of the whole feed
 * per job. Reasons outside the deny vocabulary are dropped.
 */
export async function denyJobs(jobIds: string[], reasons: string[]): Promise<DenyJobsResult> {
  const ids = [...new Set(jobIds.filter((id) => typeof id === 'string' && JOB_ID.test(id)))];
  if (ids.length === 0) return { error: 'No jobs to deny.', denied: 0 };
  if (ids.length > MAX_BULK_DENY) {
    return { error: `Deny at most ${MAX_BULK_DENY} jobs at a time.`, denied: 0 };
  }
  const tags = [...new Set(reasons.filter(isDenyReason))];

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.', denied: 0 };

  const { error: insertError } = await supabase.from('decisions').insert(
    ids.map((jobId) => ({ user_id: user.id, job_id: jobId, action: 'deny' as const, reason_tags: tags, notes: null })),
  );
  if (insertError) return { error: `Failed to record decisions: ${insertError.message}`, denied: 0 };

  try {
    await applyDecisionsLearning(
      supabase,
      user.id,
      ids.map((jobId) => ({ jobId, action: 'deny' as const, reasons: tags })),
    );
  } catch (err) {
    // The denies are recorded; only the learning step failed.
    revalidatePath('/feed');
    return {
      error: `Denied, but updating your matches failed: ${err instanceof Error ? err.message : 'unknown error'}`,
      denied: ids.length,
    };
  }

  revalidatePath('/feed');
  revalidatePath('/home');
  return { error: null, denied: ids.length };
}

export interface ClearDecisionResult {
  /** Whether the job left Saved or Applied. False means nothing changed. */
  cleared: boolean;
  error: string | null;
}

/**
 * Takes back a save or an apply: "Saved" clicked again, or "Remove from
 * Applied". The job goes back to the inbox.
 *
 * `decisions` stays append-only: this inserts a `clear` row, which the
 * job_feed view reads as undecided, and an apply after it counts again. It
 * teaches the learning layer nothing; the earlier save or apply already did.
 * The job's tracker card comes off too while it is still at the stage the
 * feed put it in (stagesClearedBy); one moved on to Interview or later stays.
 */
export async function clearDecision(jobId: string, from: ClearableStatus): Promise<ClearDecisionResult> {
  if (typeof jobId !== 'string' || !JOB_ID.test(jobId)) return { cleared: false, error: 'Missing job id.' };
  if (from !== 'save' && from !== 'applied') return { cleared: false, error: 'Nothing to remove.' };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { cleared: false, error: 'You must be signed in to do that.' };

  const { error: insertError } = await supabase
    .from('decisions')
    .insert({ user_id: user.id, job_id: jobId, action: 'clear', reason_tags: [], notes: null });
  if (insertError) return { cleared: false, error: `Couldn't remove it: ${insertError.message}` };

  const { error: cardError } = await supabase
    .from('applications')
    .delete()
    .eq('user_id', user.id)
    .eq('job_id', jobId)
    .in('stage', stagesClearedBy(from));

  revalidatePath('/feed');
  revalidatePath('/tracker');
  revalidatePath('/home');
  if (cardError) {
    return {
      cleared: true,
      error: `Removed, but its tracker card is still there: ${cardError.message}. You can close it from the tracker.`,
    };
  }
  return { cleared: true, error: null };
}

/**
 * Which of these jobs this user has already applied to, so "Did you apply?"
 * doesn't ask about one marked some other way. Status comes from the job_feed
 * view. A failed read reports nothing applied: asking again beats not asking.
 */
export async function alreadyApplied(jobIds: string[]): Promise<{ applied: string[] }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || jobIds.length === 0) return { applied: [] };

  const { data, error } = await supabase
    .from('job_feed')
    .select('job_id')
    .eq('user_id', user.id)
    .eq('status', 'applied')
    .in('job_id', jobIds.slice(0, MAX_PENDING_APPLIES));
  if (error) {
    console.error(`[apply-check] status read failed: ${error.message}`);
    return { applied: [] };
  }
  return { applied: (data ?? []).flatMap((row) => (row.job_id ? [row.job_id] : [])) };
}

/**
 * Auto-seeds the application tracker from a save/apply decision (advance-only).
 * See docs/STRUCTURE-BUILD-SPEC.md §8. Best-effort: a failure here is logged but
 * never fails the decision itself — the decision is the primary effect, and the
 * card self-heals on the next save/apply. `deny` doesn't seed.
 */
async function seedTrackerFromDecision(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  jobId: string,
  action: DecisionAction,
): Promise<void> {
  const error = await seedTrackerForDecision(supabase, userId, jobId, action);
  if (error) {
    console.error(`[tracker] seed failed for job ${jobId}: ${error}`);
  }
}

export interface RefreshFeedResult {
  error: string | null;
  /** How many newly-ingested jobs were scored into this user's feed. */
  scored: number | null;
}

/**
 * Scores any jobs the worker has ingested that this user hasn't seen yet.
 *
 * Ingestion itself is the worker's job now (GitHub Actions fills the global
 * `jobs` table); the webapp owns scoring. This button just turns freshly-
 * ingested jobs into scored `job_matches` rows on demand, rather than waiting
 * for the daily cron. Uses the service-role client because scoring reads the
 * global `jobs` table, but every write is scoped to the caller's own id.
 */
export async function refreshFeed(): Promise<RefreshFeedResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.', scored: null };

  if (!hasServiceRole()) {
    return {
      error: 'Scoring is not configured on the server yet.',
      scored: null,
    };
  }

  try {
    // Scoring stays on the deterministic heuristic + learned model, even when a
    // key is present. The LLM cold-start is a marginal nudge that fades as the
    // learned model takes over, so it's not worth the cost/dependency — the key
    // powers description reformatting and resume parsing instead. Flip to
    // `isLlmEnabled()` to A/B the LLM cold-start (e.g. for first-session polish).
    const scored = await scoreNewJobsForUser(createServiceClient(), user.id, {
      useLlm: false,
      limit: 100,
    });
    revalidatePath('/feed');
    return { error: null, scored };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Refresh failed.',
      scored: null,
    };
  }
}

/**
 * What the posting itself states, extracted deterministically at ingestion.
 * Every field is null/'unstated' when the posting is silent — the UI renders
 * nothing rather than asserting an absence.
 */
export interface StatedFacts {
  /** The level the TITLE stated, or null. Never inferred — see decision-card. */
  seniorityLevel: string | null;
  educationLevel: string | null;
  educationEquivalentOk: boolean;
  yearsExperienceMin: number | null;
  employmentType: string;
  sponsorship: string;
  travelRequired: boolean;
  dealbreakerFlags: string[];
}

export interface JobDetail {
  /** One or two plain sentences, from `readPosting`. Null until first read. */
  synopsis: string | null;
  /** What the posting asks for — not whether this user meets it. */
  requirements: PostingRequirement[];
  /**
   * This user's score as stored now. The feed list's copy is read when the
   * page loads, before background reading may have rescored this job; the
   * card shows this one so the number and the checklist always match.
   */
  score: number | null;
  /** This user's match signals — the "why this matched" bars, chips, deal-breakers. */
  signals: MatchResult['signals'] | null;
  /**
   * This user's AI verdicts on the requirements, against their active résumé.
   * Empty until the nightly cycle has judged this job; the checklist then
   * falls back to word matching, exactly as the score does.
   */
  verdicts: RequirementVerdict[];
  /** What the posting states about itself. */
  facts: StatedFacts | null;
}

const EMPTY_DETAIL: JobDetail = {
  synopsis: null,
  requirements: [],
  score: null,
  signals: null,
  verdicts: [],
  facts: null,
};

/**
 * Fetches the detail for a single open job — WITHOUT touching the LLM.
 *
 * Everything here is a database read and returns in ~300ms: the user's match
 * signals, the deterministic facts, and the raw description. The reformatted
 * The feed list query deliberately omits both `signals` and `description` — at
 * ~8.6 MB across a full feed they made every tab/filter change take seconds —
 * so the detail pane loads what it needs lazily here, once, per opened job.
 *
 * The synopsis and requirements are plain columns, written once per job by
 * `warmPostings` when the feed page they are on is opened. This read never
 * calls the LLM.
 */
export async function getJobDetail(jobId: string): Promise<JobDetail> {
  if (!jobId) return EMPTY_DETAIL;

  const timer = pageTimer('job_detail');
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return EMPTY_DETAIL;
  timer.step('auth');

  // Everything the card needs, in ONE round of parallel queries. These used to
  // run one after another (match, résumé, verdicts, job), and each is a trip to
  // the database, so opening a card waited on four in a row: about 1.6 s.
  const [{ data: match }, { data: activeResume }, { data: verdictRow }, { data: job }] = await Promise.all([
    // This user's match signals for the job (scoped by user_id; RLS enforces it).
    supabase
      .from('job_matches')
      .select('score, signals')
      .eq('user_id', user.id)
      .eq('job_id', jobId)
      .maybeSingle(),
    supabase
      .from('resumes')
      .select('id')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    // Read without the résumé filter so it can run alongside the résumé
    // lookup; it is checked against the active résumé below.
    supabase
      .from('requirement_verdicts')
      .select('resume_id, verdicts')
      .eq('user_id', user.id)
      .eq('job_id', jobId)
      .maybeSingle(),
    // The stated facts and the description come from the same row, so they're
    // read together — the facts are cheap columns, not another round trip.
    supabase
      .from('jobs')
      .select(
        'synopsis, requirements, seniority_level, education_level, education_equivalent_ok, years_experience_min, employment_type, sponsorship, travel_required, dealbreaker_flags',
      )
      .eq('id', jobId)
      .maybeSingle(),
  ]);
  timer.step('queries');
  timer.done();
  const signals = (match?.signals as unknown as MatchResult['signals']) ?? null;

  // The same verdicts the score was computed with, so the checklist and the
  // number can't disagree. Only those judged against the active résumé count.
  const verdicts =
    verdictRow && activeResume && verdictRow.resume_id === activeResume.id && Array.isArray(verdictRow.verdicts)
      ? (verdictRow.verdicts as unknown as RequirementVerdict[])
      : [];

  const facts: StatedFacts | null = job
    ? {
        seniorityLevel: job.seniority_level,
        educationLevel: job.education_level,
        educationEquivalentOk: job.education_equivalent_ok,
        yearsExperienceMin: job.years_experience_min,
        employmentType: job.employment_type,
        sponsorship: job.sponsorship,
        travelRequired: job.travel_required,
        dealbreakerFlags: job.dealbreaker_flags ?? [],
      }
    : null;

  return {
    synopsis: job?.synopsis ?? null,
    requirements: (job?.requirements as unknown as PostingRequirement[]) ?? [],
    score: typeof match?.score === 'number' ? match.score : null,
    signals,
    verdicts,
    facts,
  };
}


export interface AddJobInput {
  title: string;
  company: string;
  location: string;
  url: string;
  /** Pay as typed ("$120k – $150k"); optional. */
  salary: string;
  description: string;
  /** Where it lands: Saved, or Applied when the person already applied. */
  stage: TrackStage;
}

export type AddJobResult =
  | { error: string; jobId: null }
  | { error: null; jobId: string; title: string; company: string; alreadyExisted: boolean };

/**
 * Adds a job the person typed in (Feed and Tracker, Add a job): the same path
 * as a job saved from the browser extension, built the same way as the
 * panel's own add-by-hand form (`manualJob`). It is private to the person
 * (a capture), scored against their profile, and put on their tracker at
 * Saved or Applied, which records the decision like the feed's buttons do.
 *
 * Uses the service-role client because `jobs` is written only by it; every
 * read and write is scoped to the signed-in person's id, and saveCapture and
 * trackJob check the job is in their feed.
 */
export async function addJobByHand(input: AddJobInput): Promise<AddJobResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.', jobId: null };
  if (!hasServiceRole()) return { error: 'Adding jobs is not configured on the server yet.', jobId: null };
  if (input.stage !== 'saved' && input.stage !== 'applied') return { error: 'Choose Saved or Applied.', jobId: null };

  const check = manualJob(input);
  if (!check.ok) return { error: check.message, jobId: null };

  const service = createServiceClient();
  try {
    const saved = await saveCapture(service, user.id, check.raw, check.edits);
    if (!saved.ok) return { error: saved.message, jobId: null };

    const tracked = await trackJob(service, user.id, saved.jobId, input.stage);
    if (!tracked.ok) return { error: tracked.message, jobId: null };
    if (tracked.recorded) {
      // Learning rescores the person's whole feed; the form shouldn't wait on it.
      after(async () => {
        try {
          await applyDecisionLearning(service, user.id, saved.jobId, tracked.action);
        } catch (err) {
          console.error(`[add-job] learning after ${tracked.action} on ${saved.jobId} failed`, err);
        }
      });
    }

    revalidatePath('/feed');
    revalidatePath('/tracker');
    revalidatePath('/home');
    return {
      error: null,
      jobId: saved.jobId,
      title: saved.title,
      company: saved.company,
      alreadyExisted: saved.alreadyExisted,
    };
  } catch (err) {
    console.error('[add-job] saving failed', err);
    return { error: "Couldn't add this job. Try again in a moment.", jobId: null };
  }
}

export type EditableJobResult =
  | { error: null; job: EditableJob }
  | { error: string; job: null };

/**
 * A job's details for the Edit details form, or why it can't be edited: only
 * jobs the person saved from a page or added by hand, while they're theirs
 * alone (lib/ext/edit-job.ts).
 */
export async function getEditableJob(jobId: string): Promise<EditableJobResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.', job: null };
  if (!hasServiceRole()) return { error: 'Editing jobs is not configured on the server yet.', job: null };
  try {
    const result = await editableJob(createServiceClient(), user.id, jobId);
    return result.ok ? { error: null, job: result.job } : { error: result.message, job: null };
  } catch (err) {
    console.error('[edit-job] reading failed', err);
    return { error: "Couldn't load this job. Try again in a moment.", job: null };
  }
}

/** Saves the person's edits to a job they saved or added (lib/ext/edit-job.ts), then rescores it. */
export async function editMyJob(jobId: string, fields: Omit<AddJobInput, 'stage'>): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };
  if (!hasServiceRole()) return { error: 'Editing jobs is not configured on the server yet.' };
  try {
    const result = await editSavedJob(createServiceClient(), user.id, jobId, fields);
    if (!result.ok) return { error: result.message };
    revalidatePath('/feed');
    revalidatePath('/tracker');
    revalidatePath('/home');
    return { error: null };
  } catch (err) {
    console.error('[edit-job] saving failed', err);
    return { error: "Couldn't save your changes. Try again in a moment." };
  }
}
