'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSiteUrl } from '@/lib/site-url';
import { resolvePostAuthRedirect, sanitizeNext } from '../auth/resolve-redirect';
import type { AuthFormState } from './form-state';

function readField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** Email + password sign-in. Redirects on success, returns an error otherwise. */
export async function signInWithPassword(
  _prevState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = readField(formData, 'email');
  const password = formData.get('password');
  const next = sanitizeNext(readField(formData, 'next'));

  if (!email || typeof password !== 'string' || password.length === 0) {
    return { error: 'Enter your email and password.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { error: error.message };
  }
  if (!data.user) {
    return { error: 'Sign-in failed. Please try again.' };
  }

  const destination = await resolvePostAuthRedirect(supabase, data.user.id, next);
  redirect(destination);
}

/** Sends a magic sign-in link to the given email. */
export async function sendMagicLink(
  _prevState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = readField(formData, 'email');
  const next = sanitizeNext(readField(formData, 'next'));

  if (!email) {
    return { error: 'Enter your email first.' };
  }

  const supabase = await createClient();
  const callbackUrl = new URL('/auth/callback', getSiteUrl());
  if (next) callbackUrl.searchParams.set('next', next);

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: callbackUrl.toString() },
  });

  if (error) {
    return { error: error.message };
  }

  return { error: null, notice: `We sent a sign-in link to ${email}. Check your inbox.` };
}
