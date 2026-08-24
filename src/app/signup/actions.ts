'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSiteUrl } from '@/lib/site-url';
import { resolvePostAuthRedirect, sanitizeNext } from '../auth/resolve-redirect';
import { mapAuthError, type AuthError } from '../auth/errors';

export interface SignupResult {
  error: AuthError | null;
  /** True when Supabase created the user but has no session yet — email
   *  confirmation is on, so the card shows "check your email" instead of
   *  redirecting. */
  needsConfirmation?: boolean;
}

/**
 * Email + password sign-up. No confirm-password field — the design's Show/Hide
 * toggle is the verification, and NIST 800-63B Rev 4 wants length-only rules,
 * so the only gate is 8 characters.
 */
export async function signUpWithPassword(
  email: string,
  password: string,
  nextRaw?: string,
): Promise<SignupResult> {
  const trimmed = email.trim();
  if (!trimmed) return { error: { code: 'generic', message: 'Enter your email.' } };
  if (password.length < 8) return { error: { code: 'weak_password', message: 'Use at least 8 characters.' } };
  const next = sanitizeNext(nextRaw ?? '') ?? '/onboarding';

  const supabase = await createClient();
  const callbackUrl = new URL('/auth/callback', getSiteUrl());
  callbackUrl.searchParams.set('next', next);

  const { data, error } = await supabase.auth.signUp({
    email: trimmed,
    password,
    options: { emailRedirectTo: callbackUrl.toString() },
  });
  if (error) return { error: mapAuthError(error) };
  if (!data.user) return { error: mapAuthError(null) };

  // Confirmation on: no session, so we can't redirect — show check-your-email.
  if (!data.session) return { error: null, needsConfirmation: true };

  redirect(await resolvePostAuthRedirect(supabase, data.user.id, next));
}
