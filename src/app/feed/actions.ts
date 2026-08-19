'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { applyDecisionLearning } from '@/lib/matching/learning';
import { scoreNewJobsForUser } from '@/lib/matching/score';
import { isLlmEnabled } from '@/lib/llm';
import { stageForDecision } from '@/lib/tracker/seed';
import type { DecisionAction } from '@/lib/types';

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
    const scored = await scoreNewJobsForUser(createServiceClient(), user.id, {
      useLlm: isLlmEnabled(),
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
