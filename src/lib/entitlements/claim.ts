import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { getUserTimeZone } from '@/lib/timezone';
import { limitFor, periodKey, type EntitlementKey } from './limits';
import { planForUser } from './plan';

/**
 * The outcome of a claim, in the same shape and with the same contract as
 * llmBudget's LlmClaim: `granted` is how many the caller may use (zero when
 * capped or when the claim failed), and `error` is null only when the ceiling
 * was actually consulted. A granted zero with error null means "spent"; a
 * granted zero with an error means "could not check" — the caller degrades in
 * both cases but must be able to tell them apart.
 */
export interface EntitlementClaim {
  granted: number;
  error: string | null;
}

/**
 * Atomically claim up to `count` of an entitlement for the current period.
 *
 * Never throws: fail-closed on spend (0 when capped) and fail-open on function
 * (0 with an error when the RPC could not be reached), so a caller degrades
 * rather than 500s. Unmetered keys (limit Infinity) grant freely and never
 * touch the database; keys the user's plan excludes (limit 0) refuse the same
 * way. The limit comes from the user's plan (plan.ts). claim_entitlement is
 * granted to `authenticated` and guards on auth.uid(), so the user session
 * client is the right client here.
 */
export async function claimEntitlement(
  supabase: SupabaseClient<Database>,
  userId: string,
  key: EntitlementKey,
  count: number,
): Promise<EntitlementClaim> {
  if (count <= 0) return { granted: 0, error: null };

  const { period, limit } = limitFor(key, await planForUser(supabase, userId));
  if (limit === Infinity) return { granted: count, error: null };
  // Not in this user's plan: a plain no, without asking the database.
  if (limit === 0) return { granted: 0, error: null };

  const tz = await getUserTimeZone();
  const pk = periodKey(period, new Date(), tz);

  const { data, error } = await supabase.rpc('claim_entitlement', {
    p_user_id: userId,
    p_key: key,
    p_period_key: pk,
    p_count: count,
    p_cap: limit,
  });

  if (error) {
    const detail = error.code ? `${error.code}: ${error.message}` : error.message;
    console.error(`[entitlements] claim '${key}' failed for ${userId} — ${detail}`);
    return { granted: 0, error: detail };
  }

  return { granted: data ?? 0, error: null };
}
