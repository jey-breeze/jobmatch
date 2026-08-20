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

  revalidatePath('/network');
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
