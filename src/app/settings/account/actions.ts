'use server';

import { redirect } from 'next/navigation';
import { deleteAccountData } from '@/lib/account/delete';
import { createClient } from '@/lib/supabase/server';

export interface DeleteAccountResult {
  error: string;
}

/**
 * Deletes the signed-in user's account. `confirmation` must be the account's
 * email, checked here as well as in the form: a Server Action is a public
 * endpoint. On success the session is cleared and this redirects, so it only
 * ever returns an error.
 */
export async function deleteMyAccount(confirmation: string): Promise<DeleteAccountResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };
  if (!user.email || confirmation.trim().toLowerCase() !== user.email.toLowerCase()) {
    return { error: 'Type your email exactly as shown to confirm.' };
  }

  const { error } = await deleteAccountData(supabase, user.id);
  if (error) return { error };

  // The user no longer exists, so the server may refuse the sign-out call;
  // the session cookies are cleared either way.
  const { error: signOutError } = await supabase.auth.signOut();
  if (signOutError) console.warn(`[account] sign-out after deleting ${user.id}: ${signOutError.message}`);

  redirect('/login?deleted=1');
}
