/**
 * Gates how much LLM scoring a single scoring run may do.
 *
 * Two limits stack: only the top-ranked heuristic candidates in a run are
 * even considered for the LLM (`LLM_SCORE_TOP_N`), and a hard per-user daily
 * ceiling (`LLM_DAILY_CALL_CAP`) survives across runs — cron plus any manual
 * "run ingestion now" clicks — so one account can't run up the bill.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';

/** Per-run gate: only this many top heuristic candidates get an LLM refinement. */
export const LLM_SCORE_TOP_N = 40;
/** Per-user, per-day ceiling across every run. */
export const LLM_DAILY_CALL_CAP = 60;

/**
 * Atomically reserve up to `want` LLM calls against today's per-user budget.
 * Returns how many were actually granted — less than `want` (down to 0) once
 * the day's cap is spent. Never throws: a failed claim just means the caller
 * falls back to heuristic-only scoring for that batch.
 */
export async function claimLlmCalls(
  supabase: SupabaseClient<Database>,
  userId: string,
  want: number,
  cap: number = LLM_DAILY_CALL_CAP,
): Promise<number> {
  if (want <= 0) return 0;

  const { data, error } = await supabase.rpc('claim_llm_calls', {
    p_user_id: userId,
    p_count: want,
    p_cap: cap,
  });

  if (error) {
    console.error('[llm-budget] claim failed, falling back to heuristic-only', error);
    return 0;
  }

  return data ?? 0;
}
