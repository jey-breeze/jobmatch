'use server';

import { createClient } from '@/lib/supabase/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { claimLlmCalls, DESCRIPTION_DAILY_CALL_CAP } from '@/lib/matching/llmBudget';
import { readPosting, type PostingRequirement } from '@/lib/jobs/read-posting';
import { rescoreMatchesForJobs } from '@/lib/matching/score';

/**
 * Why a warm-up produced nothing. Reported rather than inferred: a page with
 * every job already read and a page whose every claim was denied both end at
 * `read: 0`, and only one of them is fine.
 */
export type WarmSkip =
  | 'nothing-to-read'
  | 'signed-out'
  | 'no-service-role'
  | 'query-failed'
  | 'claim-failed'
  | 'daily-cap-reached'
  | 'all-reads-failed';

export interface WarmResult {
  read: number;
  skipped: WarmSkip | null;
  /** Set only when something is actually wrong, never when merely capped. */
  error: string | null;
  /**
   * Scores that changed in the rescore after reading. When any did, the page
   * on screen is showing old numbers and old order, and the feed refreshes.
   */
  rescored?: number;
}

/**
 * Reads any of the given jobs we have not read yet, and caches the result.
 *
 * Called from the feed once its page has rendered, so the twelve roles on
 * screen are ready by the time one is opened. It is deliberately a server
 * action rather than fire-and-forget inside the page render: a promise left
 * unawaited when a server component finishes gets frozen with the function,
 * and the work completes for an unpredictable subset.
 *
 * The result is per JOB, so one user's page view warms the cache for everyone.
 * Whether they meet the requirements is decided per user, in code, at render.
 */
export async function warmPostings(jobIds: string[]): Promise<WarmResult> {
  const result = await readUnreadPostings(jobIds);

  // Rescore what is on screen against the requirements now on file. Runs even
  // when this call read nothing: another user's page view may have read these
  // postings, and this user's scores were computed before that.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user && jobIds.length > 0) {
    try {
      const rescored = await rescoreMatchesForJobs(supabase, user.id, jobIds.slice(0, 24));
      return { ...result, rescored };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[synopsis] rescore after read failed: ${message}`);
      return { ...result, error: result.error ?? message };
    }
  }
  return result;
}

async function readUnreadPostings(jobIds: string[]): Promise<WarmResult> {
  if (jobIds.length === 0) return { read: 0, skipped: 'nothing-to-read', error: null };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { read: 0, skipped: 'signed-out', error: null };
  if (!hasServiceRole()) {
    // A deployment without the service key cannot write to the global table.
    // That is a broken environment, not an empty page.
    return { read: 0, skipped: 'no-service-role', error: 'SUPABASE_SERVICE_ROLE_KEY is not set' };
  }

  // Only what is missing — a revisit costs nothing.
  const { data: pending, error: pendingError } = await supabase
    .from('jobs')
    .select('id, title, company, description')
    .in('id', jobIds.slice(0, 24))
    .is('synopsis', null);

  if (pendingError) {
    console.error(`[synopsis] could not list unread jobs: ${pendingError.message}`);
    return { read: 0, skipped: 'query-failed', error: pendingError.message };
  }

  const jobs = (pending ?? []).filter((j) => (j.description?.length ?? 0) >= 200);
  if (jobs.length === 0) return { read: 0, skipped: 'nothing-to-read', error: null };

  // One claim for the batch, so a user who pages hard cannot outrun the cap.
  const claim = await claimLlmCalls(supabase, user.id, jobs.length, DESCRIPTION_DAILY_CALL_CAP);
  if (claim.error) return { read: 0, skipped: 'claim-failed', error: claim.error };
  if (claim.granted === 0) return { read: 0, skipped: 'daily-cap-reached', error: null };

  // Service role: `jobs` is the global table and is not user-writable. The
  // rows written are the posting's own words, not anything about this user.
  const service = createServiceClient();
  let read = 0;

  let writeError: string | null = null;
  for (const job of jobs.slice(0, claim.granted)) {
    const result = await readPosting(job.title, job.company, job.description ?? '');
    if (!result) continue;

    const { error } = await service
      .from('jobs')
      .update({
        synopsis: result.synopsis,
        requirements: result.requirements as unknown as PostingRequirement[],
      })
      .eq('id', job.id);

    if (error) {
      console.error(`[synopsis] write failed for ${job.id}: ${error.message}`);
      writeError = error.message;
      continue;
    }
    read++;
  }

  if (read === 0) return { read: 0, skipped: 'all-reads-failed', error: writeError };
  return { read, skipped: null, error: writeError };
}
