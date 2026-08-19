'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { APPLICATION_STAGES, type ApplicationStage } from '@/lib/types';
import { normalizeActionInput } from './board';

export interface TrackerActionResult {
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
): Promise<TrackerActionResult> {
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

/**
 * Sets (or clears) a card's next-action date and note — the behavior-driver
 * field. Inputs are re-normalized server-side; an empty/invalid date stores
 * null. RLS scopes the update.
 */
export async function setNextAction(
  id: string,
  date: string,
  note: string,
): Promise<TrackerActionResult> {
  const { date: cleanDate, note: cleanNote } = normalizeActionInput(date, note);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error } = await supabase
    .from('applications')
    .update({ next_action_date: cleanDate, next_action_note: cleanNote })
    .eq('id', id)
    .eq('user_id', user.id);

  if (error) return { error: `Failed to save the next action: ${error.message}` };

  revalidatePath('/tracker');
  return { error: null };
}
