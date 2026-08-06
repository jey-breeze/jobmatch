'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { resetLearning } from '@/lib/matching/learning';

export interface SimpleResult {
  error: string | null;
}

export async function resetLearningAction(): Promise<SimpleResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  try {
    await resetLearning(supabase, user.id);
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to reset learning state.' };
  }

  revalidatePath('/settings/learning');
  revalidatePath('/feed');
  return { error: null };
}
