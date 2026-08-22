'use server';

import { createClient } from '@/lib/supabase/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { claimLlmCalls, DESCRIPTION_DAILY_CALL_CAP } from '@/lib/matching/llmBudget';
import { readPosting, type PostingRequirement } from '@/lib/jobs/read-posting';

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
export async function warmPostings(jobIds: string[]): Promise<{ read: number }> {
  if (jobIds.length === 0) return { read: 0 };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { read: 0 };
  if (!hasServiceRole()) return { read: 0 };

  // Only what is missing — a revisit costs nothing.
  const { data: pending } = await supabase
    .from('jobs')
    .select('id, title, company, description')
    .in('id', jobIds.slice(0, 24))
    .is('synopsis', null);

  const jobs = (pending ?? []).filter((j) => (j.description?.length ?? 0) >= 200);
  if (jobs.length === 0) return { read: 0 };

  // One claim for the batch, so a user who pages hard cannot outrun the cap.
  const granted = await claimLlmCalls(supabase, user.id, jobs.length, DESCRIPTION_DAILY_CALL_CAP);
  if (granted === 0) return { read: 0 };

  // Service role: `jobs` is the global table and is not user-writable. The
  // rows written are the posting's own words, not anything about this user.
  const service = createServiceClient();
  let read = 0;

  for (const job of jobs.slice(0, granted)) {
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
      continue;
    }
    read++;
  }

  return { read };
}
