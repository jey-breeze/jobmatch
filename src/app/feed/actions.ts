'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { applyDecisionLearning } from '@/lib/matching/learning';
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

  revalidatePath('/feed');
  return { error: null };
}
