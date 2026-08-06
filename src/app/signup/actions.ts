'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSiteUrl } from '@/lib/site-url';
import { resolvePostAuthRedirect, sanitizeNext } from '../auth/resolve-redirect';
import type { AuthFormState } from '../login/form-state';

function readField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** Email + password sign-up. Redirects immediately if email confirmation is
 * disabled; otherwise shows a "check your email" notice. */
export async function signUpWithPassword(
  _prevState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = readField(formData, 'email');
  const password = formData.get('password');
  const confirmPassword = formData.get('confirmPassword');
  const next = sanitizeNext(readField(formData, 'next'));

  if (!email) {
    return { error: 'Enter your email.' };
  }
  if (typeof password !== 'string' || password.length < 8) {
    return { error: 'Password must be at least 8 characters.' };
  }
  if (password !== confirmPassword) {
    return { error: 'Passwords do not match.' };
  }

  const supabase = await createClient();
  const callbackUrl = new URL('/auth/callback', getSiteUrl());
  callbackUrl.searchParams.set('next', next ?? '/onboarding');

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: callbackUrl.toString() },
  });

  if (error) {
    return { error: error.message };
  }

  if (!data.user) {
    return { error: 'Sign-up failed. Please try again.' };
  }

  // Email confirmation is enabled — no session yet, so we can't redirect.
  if (!data.session) {
    return {
      error: null,
      notice: `We sent a confirmation link to ${email}. Click it to finish creating your account.`,
    };
  }

  const destination = await resolvePostAuthRedirect(supabase, data.user.id, next);
  redirect(destination);
}
