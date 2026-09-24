import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { DEFAULT_PLAN, isPlan, type Plan } from './limits';

/**
 * The user's plan, from `user_plans`; no row is beta. Works with either the
 * user's session client (RLS lets them read their own row) or the service
 * client (extension routes).
 *
 * Fails closed: if the row can't be read, the answer is beta, so a database
 * blip can cost a paying user a feature for a moment but can never hand a paid
 * feature to someone who hasn't got it. The failure is logged.
 */
export async function planForUser(supabase: SupabaseClient<Database>, userId: string): Promise<Plan> {
  const { data, error } = await supabase.from('user_plans').select('plan').eq('user_id', userId).maybeSingle();
  if (error) {
    console.error(`[entitlements] plan lookup failed for ${userId}, treating as ${DEFAULT_PLAN}: ${error.message}`);
    return DEFAULT_PLAN;
  }
  return isPlan(data?.plan) ? data.plan : DEFAULT_PLAN;
}
