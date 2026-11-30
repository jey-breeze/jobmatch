'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { resetLearning } from '@/lib/matching/learning';
import { rescoreExistingMatches, scoreNewJobsForUser } from '@/lib/matching/score';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { samePlaces } from '@/lib/location/feed-places';
import {
  COMPANY_SIZES,
  DEALBREAKERS,
  DREAM_COMPANY_CAP,
  REMOTE_MODES,
  SENIORITY_LEVELS,
  type CompanyHit,
} from '@/lib/types';
import { companyLabel, requestedCompanyName } from '@/lib/dream-companies';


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
    .number()
    .nullable()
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

export type ProfileValues = z.infer<typeof profileSchema>;

export interface SaveProfileResult {
  error: string | null;
  /** Matches rescored. Zero on failure. */
  rescored: number;
  /** New jobs scored because the places changed. Zero when they didn't. */
  added?: number;
}


/**
 * Saves the profile and rescores every stored match.
 *
 * The rescore is not optional. Every field here feeds the feature vector —
 * target titles carry the heaviest weight in the whole model — and without it
 * a profile edit would only affect jobs scored after it. Existing matches
 * would keep scores computed against the old answers, so widening your titles
 * would appear to do nothing to the 1,800 jobs already in your feed. The save
 * bar says saving rescores every match; this is what makes that true.
 */
export async function saveProfile(values: unknown): Promise<SaveProfileResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.', rescored: 0 };

  // Re-validated here even though the form is typed: a Server Action is a
  // public endpoint and the types are gone by the time the request lands.
  const parsed = profileSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid profile data.', rescored: 0 };
  }

  // The places before the save, so a change to them can fill the feed with
  // jobs there now rather than after the nightly run.
  const { data: before } = await supabase
    .from('profiles')
    .select('locations, remote_modes')
    .eq('id', user.id)
    .maybeSingle();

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

  if (error) return { error: `Failed to save profile: ${error.message}`, rescored: 0 };

  let rescored = 0;
  let rescoreError: string | null = null;
  try {
    rescored = await rescoreExistingMatches(supabase, user.id);
  } catch (err) {
    rescoreError = err instanceof Error ? err.message : 'unknown error';
    console.error(`[profile] rescore after save failed: ${rescoreError}`);
  }

  // New places: score unscored jobs, in those places first (pickByPlace).
  // The feed hides jobs elsewhere, so without this a move from Boston to San
  // Francisco would show an almost empty inbox until the next night. A
  // failure here is logged and leaves the save standing; the nightly run and
  // the feed's Refresh both fill it later.
  let added = 0;
  if (!samePlaces(before, parsed.data) && hasServiceRole()) {
    try {
      added = await scoreNewJobsForUser(createServiceClient(), user.id, { useLlm: false, limit: 100 });
    } catch (err) {
      console.error(`[profile] scoring jobs in new places failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  revalidatePath('/settings/profile');
  revalidatePath('/feed');
  revalidatePath('/home');

  // A saved profile whose rescore failed is the dangerous middle state: the
  // answers changed and every score still reflects the old ones.
  if (rescoreError) {
    return {
      error: `Saved, but rescoring failed (${rescoreError}). Your scores still reflect the old profile — save again to retry.`,
      rescored: 0,
    };
  }

  return { error: null, rescored, added };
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

// ---------------------------------------------------------------- dream companies

/**
 * Search, add, request and remove dream companies (docs/DREAM-COMPANIES-PLAN.md).
 * All run as the signed-in person, so RLS keeps each to their own list, and
 * the database refuses an eleventh entry (`dream_companies_cap`).
 */

export type DreamResult = { ok: true } | { ok: false; error: string };

const CAP_MESSAGE = `You can have up to ${DREAM_COMPANY_CAP} dream companies. Remove one to add another.`;

function dreamError(error: { code?: string; hint?: string | null; message: string }): DreamResult {
  // Already on the list: the person got what they asked for.
  if (error.code === '23505') return { ok: true };
  if (error.hint === 'dream_companies_cap') return { ok: false, error: CAP_MESSAGE };
  return { ok: false, error: `Couldn’t update your dream companies: ${error.message}` };
}

function revalidateDream() {
  revalidatePath('/settings/profile');
  revalidatePath('/feed');
  revalidatePath('/home');
}

export async function searchCompanies(
  query: string,
): Promise<{ ok: true; hits: CompanyHit[] } | { ok: false; error: string }> {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return { ok: true, hits: [] };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('search_companies', { q });
  if (error) return { ok: false, error: `Search failed: ${error.message}` };
  return {
    ok: true,
    hits: (data ?? []).map((row) => ({
      id: row.id,
      name: companyLabel(row.name),
      openJobs: row.open_jobs,
      hasBoard: row.has_board,
    })),
  };
}

export async function addDreamCompany(companyId: string): Promise<DreamResult> {
  if (!z.string().uuid().safeParse(companyId).success) return { ok: false, error: 'That company wasn’t found.' };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'You must be signed in.' };
  const { error } = await supabase.from('dream_companies').insert({ user_id: user.id, company_id: companyId });
  if (error) return dreamError(error);
  revalidateDream();
  return { ok: true };
}

export async function requestDreamCompany(input: string): Promise<DreamResult> {
  const name = requestedCompanyName(input);
  if (!name) return { ok: false, error: 'Enter the company’s name (2 to 80 characters).' };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'You must be signed in.' };
  const { error } = await supabase.from('dream_companies').insert({ user_id: user.id, requested_name: name });
  if (error) return dreamError(error);
  revalidateDream();
  return { ok: true };
}

/** Removes one entry from the list, by the entry's id or by the company's. */
export async function removeDreamCompany(target: { id: string } | { companyId: string }): Promise<DreamResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'You must be signed in.' };
  const remove = supabase.from('dream_companies').delete().eq('user_id', user.id);
  const { error } = await ('id' in target ? remove.eq('id', target.id) : remove.eq('company_id', target.companyId));
  if (error) return dreamError(error);
  revalidateDream();
  return { ok: true };
}
