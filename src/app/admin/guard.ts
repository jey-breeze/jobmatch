import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

/**
 * Server-side admin gate for every /admin route (INGESTION-BUILD-SPEC §4f layer 3).
 *
 * This is a real authorization check, not UI hiding: it verifies the session and
 * the profile's is_admin flag server-side before a page renders. RLS is still
 * the authoritative boundary on the data (a non-admin gets nothing from
 * companies / agency_block_list even via the raw API), but this stops a
 * non-admin from loading the page shell at all. Returns the admin user id.
 */
export async function requireAdmin(): Promise<{ userId: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login?next=/admin/review');

  const { data: profile } = await supabase
    .from('profiles')
    .select('is_admin')
    .eq('id', user.id)
    .maybeSingle();

  // Non-admins get a 404-equivalent (notFound would leak that /admin exists;
  // redirecting to the feed is quieter). Either way they never see admin data.
  if (!profile?.is_admin) redirect('/feed');

  return { userId: user.id };
}

/** Cheap boolean check for conditionally rendering the admin nav link. */
export async function isCurrentUserAdmin(): Promise<boolean> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;

  const { data } = await supabase
    .from('profiles')
    .select('is_admin')
    .eq('id', user.id)
    .maybeSingle();
  return Boolean(data?.is_admin);
}
