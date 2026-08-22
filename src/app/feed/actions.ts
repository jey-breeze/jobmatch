'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import type { PostingRequirement } from '@/lib/jobs/read-posting';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { applyDecisionLearning } from '@/lib/matching/learning';
import { scoreNewJobsForUser } from '@/lib/matching/score';
import { stageForDecision } from '@/lib/tracker/seed';
import type { DecisionAction, MatchResult } from '@/lib/types';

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
    await applyDecisionLearning(supabase, user.id, jobId, action);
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

/**
 * Auto-seeds the application tracker from a save/apply decision (advance-only).
 * See docs/STRUCTURE-BUILD-SPEC.md §8. Best-effort: a failure here is logged but
 * never fails the decision itself — the decision is the primary effect, and the
 * card self-heals on the next save/apply. `approve`/`deny` don't seed.
 */
async function seedTrackerFromDecision(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  jobId: string,
  action: DecisionAction,
): Promise<void> {
  const stage = stageForDecision(action);
  if (!stage) return;

  // 1. Create the card if absent (do nothing on an existing one)...
  const { error: insertError } = await supabase
    .from('applications')
    .upsert({ user_id: userId, job_id: jobId, stage }, { onConflict: 'user_id,job_id', ignoreDuplicates: true });

  // 2. ...then advance only. `stage < target` uses the enum's declaration order,
  // so a re-save never drags an Interview/Offer card backwards.
  const { error: advanceError } = await supabase
    .from('applications')
    .update({ stage })
    .eq('user_id', userId)
    .eq('job_id', jobId)
    .lt('stage', stage);

  const error = insertError ?? advanceError;
  if (error) {
    console.error(`[tracker] seed failed for job ${jobId}: ${error.message}`);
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
  /** This user's match signals — the "why this matched" bars, chips, deal-breakers. */
  signals: MatchResult['signals'] | null;
  /** What the posting states about itself. */
  facts: StatedFacts | null;
}

const EMPTY_DETAIL: JobDetail = {
  synopsis: null,
  requirements: [],
  signals: null,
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

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return EMPTY_DETAIL;

  // This user's match signals for the job (scoped by user_id; RLS enforces it).
  const { data: match } = await supabase
    .from('job_matches')
    .select('signals')
    .eq('user_id', user.id)
    .eq('job_id', jobId)
    .maybeSingle();
  const signals = (match?.signals as unknown as MatchResult['signals']) ?? null;

  // The stated facts and the description come from the same row, so they're
  // read together — the facts are cheap columns, not another round trip.
  const { data: job } = await supabase
    .from('jobs')
    .select(
      'synopsis, requirements, seniority_level, education_level, education_equivalent_ok, years_experience_min, employment_type, sponsorship, travel_required, dealbreaker_flags',
    )
    .eq('id', jobId)
    .maybeSingle();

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
    signals,
    facts,
  };
}

