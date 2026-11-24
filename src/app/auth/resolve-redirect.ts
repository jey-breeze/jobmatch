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
 * Only allow a path on this site, never an open redirect.
 *
 * Checking the string alone isn't enough: browsers drop tabs and newlines
 * from URLs, so `/<tab>/evil.example` passes a "starts with one slash" test
 * and then resolves to `https://evil.example`. So the value is resolved the
 * way the browser and `new URL` will resolve it, and kept only if it stays on
 * the base origin. What comes back is the normalized path, query and hash,
 * never the raw input.
 */
const PROBE_ORIGIN = 'https://weavio.invalid';

export function sanitizeNext(next?: string | null): string | null {
  if (!next || !next.startsWith('/')) return null;
  let url: URL;
  try {
    url = new URL(next, PROBE_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PROBE_ORIGIN) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
