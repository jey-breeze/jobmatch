import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { claimLlmCalls, DESCRIPTION_DAILY_CALL_CAP } from '@/lib/matching/llmBudget';
import { rescoreMatchesForJobs } from '@/lib/matching/score';
import { runPool } from '@/lib/ingestion/pool';
import { readPosting, type PostingRequirement } from './read-posting';

/**
 * Read the requirements of a user's highest-scoring unread jobs, then rescore
 * them — during the nightly cycle, so the feed is right before it is opened.
 *
 * Why the TOP of the feed and not every new job: the requirements ceiling can
 * only lower a score. A job already near the bottom is unaffected whether its
 * posting is read or not, so reading it would be money spent to change
 * nothing. The overstated scores all sit at the top — "4 of 10 met" beside a
 * 90 — and that is exactly where the reader looks first. Reading the top N per
 * user each night fixes what is visible at a fraction of the cost of reading
 * every job ingested (thousands a day).
 *
 * Why here and not in the ingest worker: the worker already spends nearly all
 * of its 25-minute GitHub Actions window fetching boards, and the repository's
 * free Actions minutes are close to spoken for. The per-user cron runs on
 * Vercel with its own time, and reading here lets the choice of WHAT to read
 * depend on who will see it.
 *
 * A read is per job, not per user: the synopsis and requirements are written
 * to the shared `jobs` row, so one user's read serves everyone who matches it.
 *
 * Never throws. Returns what it did and, when something went wrong, why.
 */

/** Unread jobs read per user per nightly run. Each is one Haiku call. */
export const NIGHTLY_READS_PER_USER = 25;

/** Reads in flight at once. */
const READ_CONCURRENCY = 5;

/** Shorter than this and readPosting declines to read (see read-posting.ts). */
const MIN_DESCRIPTION_CHARS = 200;

export interface NightlyReadResult {
  /** Postings read and stored this run. */
  read: number;
  /** Matches whose score changed once the requirements were known. */
  rescored: number;
  /** Set when something failed. A capped budget is not a failure. */
  error: string | null;
}

interface UnreadRow {
  job_id: string;
  jobs: { title: string; company: string; description: string | null } | null;
}

export async function readTopUnreadForUser(
  service: SupabaseClient<Database>,
  userId: string,
  opts: { max?: number; deadline?: number } = {},
): Promise<NightlyReadResult> {
  const max = opts.max ?? NIGHTLY_READS_PER_USER;
  const deadline = opts.deadline ?? Number.POSITIVE_INFINITY;

  try {
    // This user's best-scoring open matches whose posting has not been read.
    // Over-fetch a little: some descriptions are too short to read and are
    // dropped below.
    const { data, error } = await service
      .from('job_matches')
      .select('job_id, jobs!inner(title, company, description)')
      .eq('user_id', userId)
      .is('jobs.synopsis', null)
      .eq('jobs.is_open', true)
      .order('score', { ascending: false })
      .limit(max * 2);
    if (error) return { read: 0, rescored: 0, error: `listing unread matches: ${error.message}` };

    const candidates = ((data ?? []) as unknown as UnreadRow[])
      .filter((r) => (r.jobs?.description?.length ?? 0) >= MIN_DESCRIPTION_CHARS)
      .slice(0, max);
    if (candidates.length === 0) return { read: 0, rescored: 0, error: null };
    // Out of time before starting: don't spend the day's budget on reads
    // that will never begin.
    if (Date.now() > deadline) return { read: 0, rescored: 0, error: null };

    // Same daily budget the feed's own reading draws on, so a user can't be
    // read for twice over by the cron and their page views together.
    const claim = await claimLlmCalls(service, userId, candidates.length, DESCRIPTION_DAILY_CALL_CAP);
    if (claim.error) return { read: 0, rescored: 0, error: `budget claim: ${claim.error}` };
    if (claim.granted === 0) return { read: 0, rescored: 0, error: null };

    const readIds: string[] = [];
    const writeErrors: string[] = [];
    // Stop starting reads near the function's time limit; the rest wait for
    // tomorrow, or for the user's page view.
    const pastDeadline = () => Date.now() > deadline;
    await runPool(candidates.slice(0, claim.granted), READ_CONCURRENCY, async (row) => {
      if (!row.jobs) return;
      const result = await readPosting(row.jobs.title, row.jobs.company, row.jobs.description ?? '');
      if (!result) return;

      const { error: writeError } = await service
        .from('jobs')
        .update({
          synopsis: result.synopsis,
          requirements: result.requirements as unknown as PostingRequirement[],
        })
        .eq('id', row.job_id);
      if (writeError) {
        writeErrors.push(writeError.message);
        return;
      }
      readIds.push(row.job_id);
    }, pastDeadline);

    const rescored = readIds.length > 0 ? await rescoreMatchesForJobs(service, userId, readIds) : 0;
    return {
      read: readIds.length,
      rescored,
      error: writeErrors.length > 0 ? `${writeErrors.length} writes failed: ${writeErrors[0]}` : null,
    };
  } catch (err) {
    return { read: 0, rescored: 0, error: err instanceof Error ? err.message : String(err) };
  }
}
