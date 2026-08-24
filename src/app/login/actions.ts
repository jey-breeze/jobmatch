'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSiteUrl } from '@/lib/site-url';
import { resolvePostAuthRedirect, sanitizeNext } from '../auth/resolve-redirect';
import { mapAuthError, type AuthError } from '../auth/errors';

export interface AuthActionResult {
  error: AuthError | null;
}

/** Email + password sign-in. Redirects on success; returns a mapped error
 *  otherwise. Redirect throws, so a caller in a transition unmounts cleanly. */
export async function loginWithPassword(
  email: string,
  password: string,
  nextRaw?: string,
): Promise<AuthActionResult> {
  const trimmed = email.trim();
  if (!trimmed || password.length === 0) {
    return { error: { code: 'generic', message: 'Enter your email and password.' } };
  }
  const next = sanitizeNext(nextRaw ?? '');

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: trimmed, password });
  if (error) return { error: mapAuthError(error) };
  if (!data.user) return { error: mapAuthError(null) };

  redirect(await resolvePostAuthRedirect(supabase, data.user.id, next));
}

/** Sends a magic sign-in link (also creates the account if new — signInWithOtp
 *  defaults to shouldCreateUser). Both the login and signup link paths use it. */
export async function sendSignInLink(email: string, nextRaw?: string): Promise<AuthActionResult> {
  const trimmed = email.trim();
  if (!trimmed) return { error: { code: 'generic', message: 'Enter your email first.' } };
  const next = sanitizeNext(nextRaw ?? '');

  const supabase = await createClient();
  const callbackUrl = new URL('/auth/callback', getSiteUrl());
  if (next) callbackUrl.searchParams.set('next', next);

  const { error } = await supabase.auth.signInWithOtp({
    email: trimmed,
    options: { emailRedirectTo: callbackUrl.toString() },
  });
  if (error) return { error: mapAuthError(error) };
  return { error: null };
}
