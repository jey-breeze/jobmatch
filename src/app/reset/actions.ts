'use server';

import { createClient } from '@/lib/supabase/server';
import { getSiteUrl } from '@/lib/site-url';
import { mapAuthError, type AuthError } from '../auth/errors';

/**
 * Sends a password-reset email. The link lands on /auth/callback, which
 * exchanges it for a session and forwards to /reset/new where the new password
 * is set. We report success regardless of whether the address exists — Supabase
 * does not disclose that, and neither should the UI.
 */
export async function requestPasswordReset(email: string): Promise<{ error: AuthError | null }> {
  const trimmed = email.trim();
  if (!trimmed) return { error: { code: 'generic', message: 'Enter your email first.' } };

  const supabase = await createClient();
  const redirectTo = new URL('/auth/callback', getSiteUrl());
  redirectTo.searchParams.set('next', '/reset/new');

  const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
    redirectTo: redirectTo.toString(),
  });
  if (error) return { error: mapAuthError(error) };
  return { error: null };
}

/**
 * Sets a new password for the signed-in user. The reset link created the
 * session, so this only runs for someone who followed a valid link.
 */
export async function setNewPassword(password: string): Promise<{ error: AuthError | null }> {
  if (password.length < 8) {
    return { error: { code: 'weak_password', message: 'Use at least 8 characters.' } };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return {
      error: { code: 'generic', message: 'Your reset link expired. Request a new one from Log in.' },
    };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: mapAuthError(error) };
  return { error: null };
}
