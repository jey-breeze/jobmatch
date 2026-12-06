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
 * Per-user, per-day ceiling on the day's LLM calls, below which a requirement
 * judgment may still claim (see judge-requirements.ts). Same shared counter
 * as the others: the nightly cycle reads up to 25 postings and then judges up
 * to 25, so 120 leaves the feed's own on-screen reading room for the rest of
 * the day.
 */
export const REQUIREMENT_JUDGE_DAILY_CALL_CAP = 120;
/**
 * Per-user, per-day ceiling for resume OCR. Deliberately small: a person
 * uploads a resume once, maybe a handful of times while iterating on it, and
 * each call is a multi-page vision read — the most expensive thing the app
 * does per call. A low cap makes re-upload loops cheap to absorb.
 */
export const OCR_DAILY_CALL_CAP = 8;
/**
 * How the caps stack. Every path below claims against ONE per-user daily
 * counter, and a cap is "the total below which this path may still claim",
 * not "this many calls of this kind". So a cap at or under what the
 * background can spend locks a feature out before the user has touched it:
 * the coach used to sit at 40 and the extension at 60, and two pages of
 * feed reading (up to 24 posting reads each) switched both off for the day.
 *
 *   background (feed reading, nightly read + judge)  up to 120
 *   Resume Studio                                    up to 150  (30 above)
 *   browser extension                                up to 180  (30 above)
 *   interview coach                                  up to 200  (20 above)
 *
 * Each step leaves room above the one before, so no feature is locked out
 * by another feature's use, and the most a user can trigger in a day is 200
 * calls. The real fix is a counter per feature (needs a migration).
 */

/**
 * Per-user, per-day ceiling for the interview coach's LLM calls (answer
 * classification per turn, session scoring). The monthly entitlement already
 * bounds sessions, but this is the spend backstop for a single runaway day —
 * claimed against the same daily counter as the paths above, with its own cap.
 * When it is spent, a turn advances on the deterministic path (no pushback) and
 * a session ends unscored, rather than the coach failing.
 *
 * Highest of the caps (see above): a session is about ten calls, so 20 above
 * the extension's line still covers two full sessions on the busiest day.
 * A spoken answer also claims one call here before it is transcribed (Groq),
 * so a voice session is about twice that.
 */
export const COACH_DAILY_CALL_CAP = 200;

/**
 * Per-user, per-day ceiling for the browser extension: its resume tailor (a
 * Sonnet call) and scoring a job it saves (one Haiku call). Above the
 * studio's line so tailoring in the studio can't lock the extension out.
 */
export const EXTENSION_DAILY_CALL_CAP = 180;

/**
 * Per-user, per-day ceiling for the Resume Studio: the tailor, the cover
 * letter builder and the bullet refiner. One claim per click.
 *
 * These are Sonnet calls, the most expensive per call after OCR, and until
 * this existed they were the only paths with no ceiling at all.
 *
 * Why higher than the others: every path claims against ONE counter, and a
 * cap is "the total below which this path may still claim". Reading the feed
 * and the nightly cycle can lift that total to 120 on their own
 * (DESCRIPTION_DAILY_CALL_CAP, REQUIREMENT_JUDGE_DAILY_CALL_CAP). A studio cap
 * at or below that would say "you've reached today's limit" to someone who has
 * not tailored anything yet, just because they browsed. 150 leaves 30 studio
 * calls above the worst background day.
 */
export const STUDIO_DAILY_CALL_CAP = 150;

/**
 * Atomically reserve up to `want` LLM calls against today's per-user budget.
 * Returns how many were actually granted — less than `want` (down to 0) once
 * the day's cap is spent.
 *
 * Never throws: a failed claim returns 0, so the caller falls back to the
 * deterministic path rather than failing the request or spending uncapped.
 * This is deliberately fail-closed on spend and fail-open on functionality.
 *
 * `claim_llm_calls` is SECURITY DEFINER and granted to `authenticated` and
 * `service_role` (migration grant_claim_llm_calls_to_authenticated). It guards
 * on auth.uid(), so a user-session client can only ever claim its own budget
 * and the service role can claim for any user. Either client works; the caller
 * passes whichever it already holds.
 */
/**
 * The outcome of a claim.
 *
 * `granted: 0` and a failed claim are not the same thing and must not look the
 * same to a caller. A granted zero means the user has spent their budget, and
 * the deterministic path is the correct answer. A failure means the ceiling
 * could not be consulted at all — a missing grant, a broken RPC, a database
 * outage — and the deterministic path is a symptom, not the answer.
 *
 * Collapsing the two hid a real outage: `claim_llm_calls` was never granted to
 * `authenticated`, so every claim from the feed returned 42501, degraded to
 * zero, and looked exactly like "nothing to read". No posting was ever read
 * and nothing anywhere said so.
 */
export interface LlmClaim {
  /** How many calls the caller may make. Zero when capped or when it failed. */
  granted: number;
  /** null when the ceiling was consulted successfully, whatever it returned. */
  error: string | null;
}

export async function claimLlmCalls(
  supabase: SupabaseClient<Database>,
  userId: string,
  want: number,
  cap: number = LLM_DAILY_CALL_CAP,
): Promise<LlmClaim> {
  if (want <= 0) return { granted: 0, error: null };

  const { data, error } = await supabase.rpc('claim_llm_calls', {
    p_user_id: userId,
    p_count: want,
    p_cap: cap,
  });

  if (error) {
    // Still degrades rather than throwing — an unreachable budget must not
    // take the feed down with it — but the caller is now told, and every one
    // of them reports it.
    const detail = error.code ? `${error.code}: ${error.message}` : error.message;
    console.error(`[llm-budget] claim failed for ${userId}, no LLM this run — ${detail}`);
    return { granted: 0, error: detail };
  }

  return { granted: data ?? 0, error: null };
}
