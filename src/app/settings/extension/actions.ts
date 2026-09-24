'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { generateToken, hashToken } from '@/lib/ext/token';

/**
 * Mint and revoke browser extension tokens. Both run as the signed-in user,
 * so RLS limits them to the user's own rows. A new token is returned in plain
 * text exactly once — only its hash is stored, so it cannot be shown again.
 */

/** Active tokens a user may hold at once — one per browser is the common case. */
const MAX_ACTIVE_TOKENS = 5;

export async function createExtensionToken(
  label: string,
): Promise<{ ok: true; token: string; id: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'You must be signed in.' };

  const cleanLabel = label.trim().replace(/\s+/g, ' ').slice(0, 60) || 'Browser extension';

  const { count, error: countError } = await supabase
    .from('extension_tokens')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .is('revoked_at', null);
  if (countError) return { ok: false, error: 'Could not check your existing tokens. Try again.' };
  if ((count ?? 0) >= MAX_ACTIVE_TOKENS) {
    return {
      ok: false,
      error: `You have ${MAX_ACTIVE_TOKENS} active tokens. Revoke one you no longer use first.`,
    };
  }

  const token = generateToken();
  const { data, error } = await supabase
    .from('extension_tokens')
    .insert({
      user_id: user.id,
      token_hash: hashToken(token),
      label: cleanLabel,
    })
    .select('id')
    .single();
  if (error || !data) return { ok: false, error: 'Could not create the token. Try again.' };

  revalidatePath('/settings/extension');
  return { ok: true, token, id: data.id };
}

export async function revokeExtensionToken(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'You must be signed in.' };

  const { error } = await supabase
    .from('extension_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', user.id)
    .is('revoked_at', null);
  if (error) return { ok: false, error: 'Could not revoke the token. Try again.' };

  revalidatePath('/settings/extension');
  return { ok: true };
}
