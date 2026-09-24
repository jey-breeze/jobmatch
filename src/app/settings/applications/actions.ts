'use server';

import { revalidatePath } from 'next/cache';
import { applicationProfileSchema } from '@/lib/application-profile';
import { createClient } from '@/lib/supabase/server';

export interface SaveApplicationProfileResult {
  error: string | null;
}

/**
 * Saves the signed-in user's application profile (one row, their own; RLS
 * enforces it too). Re-validated here: a Server Action is a public endpoint.
 */
export async function saveApplicationProfile(values: unknown): Promise<SaveApplicationProfileResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const parsed = applicationProfileSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Some details are not valid.' };

  const { error } = await supabase
    .from('application_profiles')
    .upsert({ user_id: user.id, ...parsed.data, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) return { error: `Couldn't save: ${error.message}` };

  revalidatePath('/settings/applications');
  return { error: null };
}
