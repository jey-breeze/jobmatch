'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { PRIVACY_NOTICE } from '@/lib/legal';

/**
 * Records that the signed-in user dismissed the current privacy-policy change
 * notice, so the banner stops showing on their pages and devices.
 *
 * Only the current notice's id can be stored: a Server Action is a public
 * endpoint, so an id from the client is checked rather than trusted.
 */
export async function dismissPrivacyNotice(noticeId: string): Promise<{ error: string | null }> {
  if (!PRIVACY_NOTICE || noticeId !== PRIVACY_NOTICE.id) {
    return { error: 'That notice is no longer current. Reload the page.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error } = await supabase
    .from('profiles')
    .update({ privacy_notice_seen: noticeId })
    .eq('id', user.id);
  if (error) return { error: `Could not save that: ${error.message}` };

  revalidatePath('/', 'layout');
  return { error: null };
}
