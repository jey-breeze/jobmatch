import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { ApplicationStage, DecisionAction } from '@/lib/types';

/**
 * Which tracker stage a feed decision seeds — or null when the decision
 * doesn't touch the tracker at all.
 *
 * `applied` seeds the Applied column, `save` seeds the Saved column, `deny`
 * seeds nothing. The caller applies this advance-only — a returned stage never
 * downgrades a card already further along (docs/STRUCTURE-BUILD-SPEC.md §8).
 */
export function stageForDecision(action: DecisionAction): ApplicationStage | null {
  switch (action) {
    case 'applied':
      return 'applied';
    case 'save':
      return 'saved';
    default:
      return null;
  }
}

/**
 * Seeds the tracker from a save/apply decision, advance-only. Shared by the
 * feed's decision action and the extension's track route, so both write the
 * card the same way. Returns the error message, or null; `deny` is a no-op.
 * `application_events` is written by a trigger, so there is nothing else to do.
 */
export async function seedTrackerForDecision(
  supabase: SupabaseClient<Database>,
  userId: string,
  jobId: string,
  action: DecisionAction,
): Promise<string | null> {
  const stage = stageForDecision(action);
  if (!stage) return null;

  // 1. Create the card if absent (do nothing on an existing one)...
  const { error: insertError } = await supabase
    .from('applications')
    .upsert({ user_id: userId, job_id: jobId, stage }, { onConflict: 'user_id,job_id', ignoreDuplicates: true });

  // 2. ...then advance only. `stage < target` uses the enum's declaration order,
  // so a re-save never drags an Interview/Offer card backwards.
  const { error: advanceError } = await supabase
    .from('applications')
    .update({ stage })
    .eq('user_id', userId)
    .eq('job_id', jobId)
    .lt('stage', stage);

  return (insertError ?? advanceError)?.message ?? null;
}
