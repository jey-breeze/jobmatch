/**
 * Hard ceiling on how much Anthropic spend a single account can trigger.
 *
 * Signup is open, and two authenticated paths reach the LLM: match scoring
 * (once per new job) and description reformatting (once per uncached job
 * opened). Neither is bounded by anything the user can't repeat, so without a
 * server-side cap one account — or a stream of throwaway accounts — can run up
 * the bill. The cap is enforced in Postgres, not here, so it survives across
 * requests, processes, and concurrent calls.
 *
 * Two limits stack on the scoring path: only the top-ranked heuristic
 * candidates in a run are even considered for the LLM (`LLM_SCORE_TOP_N`), and
 * a per-user daily ceiling (`LLM_DAILY_CALL_CAP`) spans every run — cron plus
 * any number of manual "run ingestion now" clicks.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';

/** Per-run gate: only this many top heuristic candidates get an LLM refinement. */
export const LLM_SCORE_TOP_N = 40;
/** Per-user, per-day ceiling for LLM match scoring, across every run. */
export const LLM_DAILY_CALL_CAP = 60;
/**
 * Per-user, per-day ceiling for description reformatting. Separate budget from
 * scoring so a day spent reading jobs can't starve scoring (or vice versa) —
 * they're claimed under different cap values against the same daily counter.
 */
export const DESCRIPTION_DAILY_CALL_CAP = 120;
/**
 * Per-user, per-day ceiling for résumé OCR. Deliberately small: a person
 * uploads a résumé once, maybe a handful of times while iterating on it, and
 * each call is a multi-page vision read — the most expensive thing the app
 * does per call. A low cap makes re-upload loops cheap to absorb.
 */
export const OCR_DAILY_CALL_CAP = 8;

/**
 * Atomically reserve up to `want` LLM calls against today's per-user budget.
 * Returns how many were actually granted — less than `want` (down to 0) once
 * the day's cap is spent.
 *
 * Never throws: a failed claim returns 0, so the caller falls back to the
 * deterministic path rather than failing the request or spending uncapped.
 * This is deliberately fail-closed on spend and fail-open on functionality.
 *
 * `claim_llm_calls` is SECURITY DEFINER with EXECUTE revoked from
 * anon/authenticated, so this must be called with the service-role client —
 * a user-session client cannot execute it, and therefore cannot raise or
 * bypass its own cap.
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
    console.error('[llm-budget] claim failed, falling back to no-LLM path', error);
    return 0;
  }

  return data ?? 0;
}
