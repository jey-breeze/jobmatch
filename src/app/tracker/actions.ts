'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { APPLICATION_STAGES, type ApplicationStage } from '@/lib/types';

export interface UpdateStageResult {
  error: string | null;
}

/**
 * Moves a tracker card to a new stage. Unlike the feed's auto-seed (which is
 * advance-only), a manual move here is free-form — the user can send a card to
 * any stage, including back to Saved or straight to Closed. RLS scopes the
 * update to the caller's own rows; the `user_id` filter is belt-and-suspenders.
 */
export async function updateApplicationStage(
  id: string,
  stage: string,
): Promise<UpdateStageResult> {
  if (!APPLICATION_STAGES.includes(stage as ApplicationStage)) {
    return { error: 'Invalid stage.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error } = await supabase
    .from('applications')
    .update({ stage: stage as ApplicationStage })
    .eq('id', id)
    .eq('user_id', user.id);

  if (error) return { error: `Failed to move card: ${error.message}` };

  revalidatePath('/tracker');
  return { error: null };
}
