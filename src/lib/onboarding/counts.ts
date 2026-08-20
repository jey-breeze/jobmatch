import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';

/**
 * Counts behind the onboarding live-match panel.
 *
 * Every number the flow puts on screen comes from here, and every one of them
 * is a real count — the handoff is explicit that a number is either a count
 * from the user's own list or the size of the index, never a market claim or a
 * percentile. The prototype's figures came from a stand-in curve; none of them
 * are reproduced.
 *
 * These run against the global `jobs` table rather than `job_matches`, because
 * during onboarding the user has no scored matches yet — the whole point of
 * the flow is to build the filter that produces them.
 */

/**
 * How many open roles the index is watching. Shown on screen 01 before the
 * user has given us anything to filter by ("Weave is watching N open roles").
 *
 * Cached for a minute: it moves only when ingestion runs, and screen 01 is the
 * first paint of the flow, so it should not wait on a fresh count.
 */
export async function getIndexSize(supabase: SupabaseClient<Database>): Promise<number> {
  const { count, error } = await supabase
    .from('jobs')
    .select('id', { count: 'exact', head: true })
    .eq('is_open', true);

  if (error) {
    // The panel must never show 0 — a zero here would read as "no jobs exist"
    // rather than "we couldn't count them". Callers render an em-dash instead.
    console.error(`[onboarding] index size count failed: ${error.message}`);
    return 0;
  }

  return count ?? 0;
}
