import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { scoreNewJobsForUser } from '@/lib/matching/score';
import { boardsFor } from './dream';
import { DEFAULT_LIMIT_PER_SOURCE, runOneSource } from './runner';

/** A board fetched more recently than this is left alone on a visit. */
export const DREAM_REFRESH_AFTER_MS = 2 * 60 * 60 * 1000;

export interface DreamRefresh {
  /** Boards fetched on this visit. */
  fetched: number;
  /** New jobs written across them. */
  inserted: number;
  /** New matches scored for the visitor. */
  scored: number;
}

/**
 * Re-fetches one person's dream company boards that are more than two hours
 * old, then scores what's new for them. Each board is claimed first by moving
 * its last_run_at forward only if it's still old, so two visits at once (or a
 * visit during the worker's run) fetch it once. A visit never closes jobs:
 * only the worker's full runs do, as before.
 */
export async function refreshDreamBoards(
  supabase: SupabaseClient<Database>,
  userId: string,
  now: number = Date.now(),
): Promise<DreamRefresh> {
  const { data: picks, error } = await supabase
    .from('dream_companies')
    .select('company_id')
    .eq('user_id', userId)
    .not('company_id', 'is', null);
  if (error) throw new Error(`refreshDreamBoards: failed to load dream companies: ${error.message}`);
  const companyIds = (picks ?? []).flatMap((p) => (p.company_id ? [p.company_id] : []));
  if (companyIds.length === 0) return { fetched: 0, inserted: 0, scored: 0 };

  const boardIds = await boardsFor(supabase, companyIds);
  if (boardIds.length === 0) return { fetched: 0, inserted: 0, scored: 0 };

  const cutoff = new Date(now - DREAM_REFRESH_AFTER_MS).toISOString();
  const { data: sources, error: sourceError } = await supabase
    .from('job_sources')
    .select('*')
    .in('id', boardIds)
    .is('user_id', null)
    .eq('active', true)
    .or(`last_run_at.is.null,last_run_at.lt.${cutoff}`);
  if (sourceError) throw new Error(`refreshDreamBoards: failed to load boards: ${sourceError.message}`);

  // Failing boards back off (next_due_at), as in the worker.
  const due = (sources ?? []).filter((s) => !s.next_due_at || Date.parse(s.next_due_at) <= now);

  const results = await Promise.all(
    due.map(async (source) => {
      const claim = supabase
        .from('job_sources')
        .update({ last_run_at: new Date(now).toISOString() })
        .eq('id', source.id);
      const { data: claimed, error: claimError } = await (source.last_run_at
        ? claim.eq('last_run_at', source.last_run_at)
        : claim.is('last_run_at', null)
      ).select('id');
      if (claimError) throw new Error(`refreshDreamBoards: failed to claim ${source.id}: ${claimError.message}`);
      if (!claimed || claimed.length === 0) return null; // someone else got it first
      // The row as it was, so the adapter's `since` is the last real fetch.
      return runOneSource(supabase, source, DEFAULT_LIMIT_PER_SOURCE, { closeMode: 'off' });
    }),
  );
  const ran = results.filter((r) => r !== null);
  const inserted = ran.reduce((n, r) => n + (r.inserted ?? 0), 0);
  const scored = inserted > 0 ? await scoreNewJobsForUser(supabase, userId, { useLlm: false, limit: 100 }) : 0;
  return { fetched: ran.length, inserted, scored };
}
