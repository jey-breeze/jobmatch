import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { getUserTimeZone } from '@/lib/timezone';
import { limitFor, periodKey, remaining, resetsOn, type EntitlementKey } from './limits';
import { planForUser } from './plan';

export interface EntitlementStatus {
  used: number;
  /** Infinity for an unmetered key. */
  limit: number;
  /** Infinity for an unmetered key. */
  remaining: number;
  periodKey: string;
  /** YYYY-MM-DD the allowance resets, or null for a lifetime limit. */
  resetsOn: string | null;
}

/**
 * Read-only entitlement status for the UI meter. Reads the user's own usage row
 * (RLS allows select of own rows). Never throws: on a read failure it reports
 * zero usage, so a transient blip shows the full allowance rather than a wall.
 * Unmetered keys report Infinity without a query.
 */
export async function entitlementStatus(
  supabase: SupabaseClient<Database>,
  userId: string,
  key: EntitlementKey,
): Promise<EntitlementStatus> {
  const { period, limit } = limitFor(key, await planForUser(supabase, userId));
  const tz = await getUserTimeZone();
  const pk = periodKey(period, new Date(), tz);

  if (limit === Infinity) {
    return { used: 0, limit, remaining: Infinity, periodKey: pk, resetsOn: null };
  }

  const { data } = await supabase
    .from('entitlement_usage')
    .select('used')
    .eq('user_id', userId)
    .eq('key', key)
    .eq('period_key', pk)
    .maybeSingle();

  const used = data?.used ?? 0;
  return {
    used,
    limit,
    remaining: remaining(limit, used),
    periodKey: pk,
    resetsOn: resetsOn(period, pk),
  };
}
