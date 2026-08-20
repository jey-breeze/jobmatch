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

/** The in-progress answers the panel counts against. */
export interface CountFilter {
  titles: string[];
  /**
   * Concrete places only. "Anywhere in the US" is a stance, not somewhere to
   * match a job's location text against, so the caller strips it.
   */
  locations: string[];
  remoteModes: string[];
  dealbreakers: string[];
  /** Hard floor in dollars — the only pay control that filters. */
  salaryFloor: number | null;
  hideUnlisted: boolean;
  /** Ranking target in dollars. Never affects `total`. */
  target: number | null;
}

export interface MatchCounts {
  total: number;
  remote: number;
  /** Postings that state a salary. */
  disclosed: number;
  unlisted: number;
  strong: number;
  atTarget: number;
}

export const EMPTY_COUNTS: MatchCounts = {
  total: 0,
  remote: 0,
  disclosed: 0,
  unlisted: 0,
  strong: 0,
  atTarget: 0,
};

/**
 * Counts the user's in-progress match list.
 *
 * Delegates to the `onboarding_counts` RPC rather than composing PostgREST
 * filters: the title predicate has to reach the database as OR'd literal
 * patterns for the trigram index to apply (the set-based form measured 4.4s
 * against 20ms), and building that string in TypeScript would mean
 * hand-escaping user text into SQL. The function does it with quote_literal.
 *
 * Returns null on failure so the panel can hold its last good number — the
 * handoff is explicit that it must never flash 0 or a skeleton.
 */
export async function getMatchCounts(
  supabase: SupabaseClient<Database>,
  filter: CountFilter,
): Promise<MatchCounts | null> {
  const { data, error } = await supabase.rpc('onboarding_counts', {
    p_titles: filter.titles,
    p_locations: filter.locations,
    p_remote: filter.remoteModes,
    p_dealbreakers: filter.dealbreakers,
    p_floor: filter.salaryFloor,
    p_hide_unlisted: filter.hideUnlisted,
    p_target: filter.target,
  });

  if (error) {
    console.error(`[onboarding] count query failed: ${error.message}`);
    return null;
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;

  return {
    total: Number(row.total ?? 0),
    remote: Number(row.remote ?? 0),
    disclosed: Number(row.disclosed ?? 0),
    unlisted: Number(row.unlisted ?? 0),
    strong: Number(row.strong ?? 0),
    atTarget: Number(row.at_target ?? 0),
  };
}

/**
 * How many open roles the index is watching. Shown on screen 01, before the
 * user has given us anything to filter by ("Weave is watching N open roles").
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
