import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';

/**
 * Shared post-authentication redirect logic, used by login/signup Server
 * Actions and the OAuth/magic-link callback route.
 *
 * The onboarding gate always wins: the matching engine needs structured
 * profile data, so an account that hasn't finished onboarding is sent there
 * regardless of `?next=`. Once onboarding is complete, `next` (set by
 * `src/proxy.ts` when it bounces an unauthenticated user off a protected
 * page) is honoured; otherwise we land on `/home`.
 */
export async function resolvePostAuthRedirect(
  supabase: SupabaseClient<Database>,
  userId: string,
  next?: string | null,
): Promise<string> {
  const safeNext = sanitizeNext(next);

  const { data: profile } = await supabase
    .from('profiles')
    .select('onboarding_completed_at')
    .eq('id', userId)
    .maybeSingle();

  if (!profile?.onboarding_completed_at) {
    return '/onboarding';
  }

  return safeNext ?? '/home';
}

/**
 * Only allow same-site, single-leading-slash paths, never an open redirect.
 * Browsers read `/\host` like `//host`, so a backslash after the slash is
 * refused too.
 */
export function sanitizeNext(next?: string | null): string | null {
  if (!next) return null;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  return next;
}
