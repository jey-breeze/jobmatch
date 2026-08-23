'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { resetLearning } from '@/lib/matching/learning';
import {
  COMPANY_SIZES,
  DEALBREAKERS,
  REMOTE_MODES,
  SENIORITY_LEVELS,
} from '@/lib/types';

import type { ProfileFormState } from './form-state';

const profileSchema = z.object({
  full_name: z
    .string()
    .trim()
    .max(200)
    .transform((v) => (v.length > 0 ? v : null)),
  target_titles: z.array(z.string().trim().min(1)).max(20),
  seniority: z.array(z.enum(SENIORITY_LEVELS)),
  industries: z.array(z.string().trim().min(1)).max(20),
  locations: z.array(z.string().trim().min(1)).max(20),
  remote_modes: z.array(z.enum(REMOTE_MODES)),
  min_salary: z
    .string()
    .trim()
    .transform((v) => (v.length > 0 ? Number(v) : null))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 10_000_000), {
      message: 'Minimum salary must be a non-negative number.',
    }),
  salary_currency: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => /^[A-Z]{3}$/.test(v), { message: 'Currency must be a 3-letter code, e.g. USD.' }),
  company_sizes: z.array(z.enum(COMPANY_SIZES)),
  dealbreakers: z.array(z.enum(DEALBREAKERS)),
});

/** Splits a comma-separated free-text field into a trimmed, deduped list. */
function splitList(value: FormDataEntryValue | null): string[] {
  if (typeof value !== 'string') return [];
  return [
    ...new Set(
      value
        .split(',')
        .map((v) => v.trim())
        .filter((v) => v.length > 0),
    ),
  ];
}

export async function updateProfile(
  _prevState: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: 'You must be signed in to do that.', notice: null };
  }

  const parsed = profileSchema.safeParse({
    full_name: formData.get('full_name') ?? '',
    target_titles: splitList(formData.get('target_titles')),
    seniority: formData.getAll('seniority'),
    industries: splitList(formData.get('industries')),
    locations: splitList(formData.get('locations')),
    remote_modes: formData.getAll('remote_modes'),
    min_salary: formData.get('min_salary') ?? '',
    salary_currency: formData.get('salary_currency') || 'USD',
    company_sizes: formData.getAll('company_sizes'),
    dealbreakers: formData.getAll('dealbreakers'),
  });

  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Invalid profile data.';
    return { error: message, notice: null };
  }

  const { error } = await supabase
    .from('profiles')
    .update({
      full_name: parsed.data.full_name,
      target_titles: parsed.data.target_titles,
      seniority: parsed.data.seniority,
      industries: parsed.data.industries,
      locations: parsed.data.locations,
      remote_modes: parsed.data.remote_modes,
      min_salary: parsed.data.min_salary,
      salary_currency: parsed.data.salary_currency,
      company_sizes: parsed.data.company_sizes,
      dealbreakers: parsed.data.dealbreakers,
    })
    .eq('id', user.id);

  if (error) {
    return { error: `Failed to save profile: ${error.message}`, notice: null };
  }

  revalidatePath('/settings/profile');
  revalidatePath('/feed');
  return { error: null, notice: 'Profile saved.' };
}

/**
 * Clears the learned weights and token affinities back to defaults. Decision
 * history is untouched — the model relearns from the user's next decisions.
 */
export async function startFreshAction(): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  try {
    await resetLearning(supabase, user.id);
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to reset.' };
  }

  revalidatePath('/settings/profile');
  revalidatePath('/feed');
  return { error: null };
}
