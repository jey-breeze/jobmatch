import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { seedTrackerForDecision } from '@/lib/tracker/seed';
import type { ApplicationStage, DecisionAction } from '@/lib/types';

/**
 * Record a job to the tracker from the extension (extension plan Step 1.5).
 *
 * In the feed, Save and Applied are decisions: they go into the append-only
 * `decisions` log, which sets the job's status in `job_feed`, trains the
 * learning layer, and seeds the tracker. The extension does exactly the same,
 * so a job marked Applied from the extension reads as applied everywhere, and
 * counts as the strongest positive signal the learner gets.
 *
 * A repeat is not a new event: marking Applied on a job whose status is already
 * applied (or Saved on one already saved or applied) records nothing, so the
 * learner isn't nudged twice for one choice. The tracker write still runs; it
 * is advance-only and idempotent. Learning is left to the caller, which runs it
 * after responding because it rescores the user's whole feed.
 */

/** Stages the extension offers. Later stages are the tracker's to set. */
export const TRACK_STAGES = ['saved', 'applied'] as const satisfies readonly ApplicationStage[];
export type TrackStage = (typeof TRACK_STAGES)[number];

const ACTION_FOR: Record<TrackStage, DecisionAction> = { saved: 'save', applied: 'applied' };

/** The feed status (from `job_feed`) that already covers a stage. */
export function alreadyRecorded(stage: TrackStage, status: string | null): boolean {
  if (stage === 'applied') return status === 'applied';
  return status === 'save' || status === 'applied';
}

export type TrackResult =
  | {
      ok: true;
      /** The card's stage now, which may be further along than requested. */
      stage: ApplicationStage;
      /** A new decision was recorded; the caller should run learning. */
      recorded: boolean;
      action: DecisionAction;
    }
  | { ok: false; error: 'not_found'; message: string };

export async function trackJob(
  supabase: SupabaseClient<Database>,
  userId: string,
  jobId: string,
  stage: TrackStage,
): Promise<TrackResult> {
  // Only a job in this user's feed. Captured jobs are private, and the service
  // client bypasses RLS, so this check is the authorization.
  const { data: match, error: matchError } = await supabase
    .from('job_matches')
    .select('job_id')
    .eq('user_id', userId)
    .eq('job_id', jobId)
    .maybeSingle();
  if (matchError) throw new Error(`reading the match failed: ${matchError.message}`);
  if (!match) {
    return { ok: false, error: 'not_found', message: 'Save this job to Weavio first.' };
  }

  // Status is derived; read it from job_feed rather than recomputing it. A
  // closed job nobody decided on has no row, which is the same as pending.
  const { data: feed, error: feedError } = await supabase
    .from('job_feed')
    .select('status')
    .eq('user_id', userId)
    .eq('job_id', jobId)
    .maybeSingle();
  if (feedError) throw new Error(`reading the job's status failed: ${feedError.message}`);

  const action = ACTION_FOR[stage];
  const recorded = !alreadyRecorded(stage, feed?.status ?? null);
  if (recorded) {
    const { error } = await supabase
      .from('decisions')
      .insert({ user_id: userId, job_id: jobId, action, reason_tags: [], notes: null });
    if (error) throw new Error(`recording the decision failed: ${error.message}`);
  }

  // The card is what the user asked for here, so a failure is an error, not a
  // log line. A retry is safe: the decision now exists and won't repeat.
  const seedError = await seedTrackerForDecision(supabase, userId, jobId, action);
  if (seedError) throw new Error(`adding the job to the tracker failed: ${seedError}`);

  const { data: card, error: cardError } = await supabase
    .from('applications')
    .select('stage')
    .eq('user_id', userId)
    .eq('job_id', jobId)
    .single();
  if (cardError) throw new Error(`reading the tracker card failed: ${cardError.message}`);

  return { ok: true, stage: card.stage, recorded, action };
}
