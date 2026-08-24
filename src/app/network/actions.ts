'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { parseContactInput, type ContactFormValues } from './contacts';
import { parseInteractionInput, type InteractionFormValues } from './interactions';

export interface ContactActionResult {
  error: string | null;
}

export async function createContact(raw: ContactFormValues): Promise<ContactActionResult> {
  const { values, error } = parseContactInput(raw);
  if (!values) return { error };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error: dbError } = await supabase.from('contacts').insert({ user_id: user.id, ...values });
  if (dbError) return { error: `Failed to add contact: ${dbError.message}` };

  revalidatePath('/network');
  return { error: null };
}

export async function updateContact(
  id: string,
  raw: ContactFormValues,
): Promise<ContactActionResult> {
  const { values, error } = parseContactInput(raw);
  if (!values) return { error };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error: dbError } = await supabase
    .from('contacts')
    .update(values)
    .eq('id', id)
    .eq('user_id', user.id);
  if (dbError) return { error: `Failed to save contact: ${dbError.message}` };

  revalidatePath('/network');
  return { error: null };
}

export async function deleteContact(id: string): Promise<ContactActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error: dbError } = await supabase
    .from('contacts')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);
  if (dbError) return { error: `Failed to delete contact: ${dbError.message}` };

  revalidatePath('/network');
  return { error: null };
}

export async function addInteraction(
  contactId: string,
  raw: InteractionFormValues,
  /**
   * The rescheduled follow-up, resolved to an ISO date (or null to clear it).
   * Passing `undefined` leaves the existing date alone; the log form always
   * sends a value, because rescheduling is part of the same save — that is the
   * loop the whole page is built around.
   */
  nextFollowUp?: string | null,
): Promise<ContactActionResult> {
  const { values, error } = parseInteractionInput(raw);
  if (!values) return { error };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error: dbError } = await supabase
    .from('contact_interactions')
    .insert({ user_id: user.id, contact_id: contactId, ...values });
  if (dbError) return { error: `Failed to log interaction: ${dbError.message}` };

  // Reschedule in the same call. A failure here is reported rather than
  // swallowed: the touch is logged but the clock did not move, and a silent
  // version of that would leave the contact stuck in whatever group it was in.
  if (nextFollowUp !== undefined) {
    const { error: updateError } = await supabase
      .from('contacts')
      .update({ follow_up_date: nextFollowUp })
      .eq('id', contactId)
      .eq('user_id', user.id);
    if (updateError) {
      return { error: `Logged the touch, but couldn't reschedule: ${updateError.message}` };
    }
  }

  // Home's "Needs you" reads contacts.follow_up_date too, so it must refresh.
  revalidatePath('/network');
  revalidatePath('/home');
  return { error: null };
}

/** Sets or clears a contact's follow-up date directly (the chip's "+ set
 *  follow-up" and the overflow "Change follow-up"). */
export async function setFollowUp(
  contactId: string,
  followUpDate: string | null,
): Promise<ContactActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error } = await supabase
    .from('contacts')
    .update({ follow_up_date: followUpDate })
    .eq('id', contactId)
    .eq('user_id', user.id);
  if (error) return { error: `Failed to set follow-up: ${error.message}` };

  revalidatePath('/network');
  revalidatePath('/home');
  return { error: null };
}

export async function deleteInteraction(id: string): Promise<ContactActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error: dbError } = await supabase
    .from('contact_interactions')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);
  if (dbError) return { error: `Failed to delete interaction: ${dbError.message}` };

  revalidatePath('/network');
  return { error: null };
}
