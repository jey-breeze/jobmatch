import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';

/**
 * Deletes the signed-in user's account and everything in it (Settings →
 * Account; the privacy policy points here).
 *
 * Two steps, in this order:
 * 1. The resume files in Storage (`resumes/<userId>/...`). Storage objects
 *    can't be removed from SQL, and the user's own session may delete them
 *    (bucket policy "own resume objects delete").
 * 2. `delete_my_account()`: the jobs only this user captured with the browser
 *    extension, then the auth user, which cascades to every user-owned table.
 *    See migration 20260924192247_delete_my_account.
 *
 * Files first, so a failure leaves the account intact rather than an account
 * whose files are gone, or files nobody can reach. If step 2 fails after step
 * 1, the account remains without its resume files; the user can upload again
 * or retry the deletion.
 *
 * `supabase` must be the user-session client (RLS applies): both steps act
 * only on the session's own user.
 */

const BUCKET = 'resumes';
/** Storage lists at most this many per call. */
const PAGE = 1000;

export async function deleteAccountData(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<{ error: string | null }> {
  const storage = supabase.storage.from(BUCKET);

  // List everything first, then remove: removing while paging would shift the
  // pages under us.
  const paths: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await storage.list(userId, { limit: PAGE, offset });
    if (error) return { error: `Couldn't read your resume files: ${error.message}` };
    paths.push(...(data ?? []).map((f) => `${userId}/${f.name}`));
    if (!data || data.length < PAGE) break;
  }
  for (let i = 0; i < paths.length; i += PAGE) {
    const { error } = await storage.remove(paths.slice(i, i + PAGE));
    if (error) return { error: `Couldn't delete your resume files: ${error.message}` };
  }

  const { error } = await supabase.rpc('delete_my_account');
  if (error) return { error: `Couldn't delete your account: ${error.message}` };
  return { error: null };
}
