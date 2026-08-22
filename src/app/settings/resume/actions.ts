'use server';

import { revalidatePath } from 'next/cache';
import { uploadResume } from '@/app/onboarding/actions';
import { createClient } from '@/lib/supabase/server';
import { track } from '@/lib/analytics/track';
import { rescoreExistingMatches } from '@/lib/matching/score';
import {
  EDITABLE_FIELDS,
  validateOverrides,
  type ResumeOverrides,
  type ValidationResult,
} from '@/lib/resume/signal-merge';
import { EMPTY_RESUME_SIGNAL, type ResumeSignal } from '@/lib/types';
import type { Json } from '@/lib/db';

import type { ResumeUploadState } from './form-state';

/**
 * Re-upload the active resume from Settings.
 *
 * Delegates to the same `uploadResume` pipeline the onboarding wizard uses, so
 * there is exactly one implementation of upload -> extract -> parse ->
 * deactivate-previous. A parse failure is surfaced as a notice rather than an
 * error: the file is stored and the resume row exists either way, it just
 * contributes no parsed signal to matching until it parses.
 */
export async function reuploadResume(
  _prevState: ResumeUploadState,
  formData: FormData,
): Promise<ResumeUploadState> {
  const result = await uploadResume(formData);

  if (!result.ok) {
    return { error: result.error, notice: null };
  }

  revalidatePath('/settings/resume');
  revalidatePath('/feed');

  if (result.warning) {
    return { error: null, notice: `${result.resume.file_name ?? 'Resume'} uploaded. ${result.warning}` };
  }

  return {
    error: null,
    notice: `${result.resume.file_name ?? 'Resume'} uploaded and parsed. New jobs will be scored against it.`,
  };
}

/**
 * Saves corrections to what we read off the résumé, then rescores.
 *
 * The rescore is awaited rather than fired and forgotten: the user has just
 * told us something about themselves that changes matching, and the point of
 * the button is to see the feed change. Reporting how many matches moved also
 * makes the cause obvious — scores shifting across the whole feed with no
 * explanation reads as a bug.
 */
export async function saveResumeOverrides(
  overrides: ResumeOverrides,
): Promise<{ error: string | null; fieldErrors: ValidationResult['errors']; rescored: number }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'You must be signed in to do that.', fieldErrors: {}, rescored: 0 };
  }

  // Only the fields we declared editable get through. The column is jsonb, so
  // an unexpected key would persist silently and only be dropped on read.
  const clean: ResumeOverrides = {};
  for (const field of EDITABLE_FIELDS) {
    if (field in overrides) Object.assign(clean, { [field]: overrides[field] });
  }

  // The area-sum check needs the total this profile actually carries, which
  // may come from the parse rather than from this edit.
  const { data: resume } = await supabase
    .from('resumes')
    .select('parsed')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const parsed: ResumeSignal =
    resume?.parsed && typeof resume.parsed === 'object'
      ? { ...EMPTY_RESUME_SIGNAL, ...(resume.parsed as Partial<ResumeSignal>) }
      : EMPTY_RESUME_SIGNAL;

  // Validated server-side regardless of what the form checked: once a number
  // is typed by hand the app treats it as fact, so a bad value corrupts
  // matching more thoroughly than a bad parse ever did.
  const { ok, errors } = validateOverrides(clean, parsed);
  if (!ok) {
    return { error: 'Some fields need fixing.', fieldErrors: errors, rescored: 0 };
  }

  const { error } = await supabase
    .from('profiles')
    .update({ resume_overrides: clean as unknown as Json })
    .eq('id', user.id);

  if (error) {
    return { error: `Could not save: ${error.message}`, fieldErrors: {}, rescored: 0 };
  }

  // Every stored match is scored against this signal, so all of them are now
  // stale — not just the ones on screen.
  let rescored = 0;
  let rescoreError: string | null = null;
  try {
    rescored = await rescoreExistingMatches(supabase, user.id);
  } catch (err) {
    rescoreError = err instanceof Error ? err.message : 'unknown error';
    console.error(`[resume] rescore after override save failed: ${rescoreError}`);
  }

  // Which fields people correct is a standing measurement of what the parser
  // gets wrong — the only one we have, since nothing else compares the parse
  // against the truth.
  await track('resume_profile_edited', { fields: Object.keys(clean).sort() });

  revalidatePath('/settings/resume');
  revalidatePath('/feed');
  revalidatePath('/home');

  // A saved edit whose rescore failed is the dangerous middle state: the
  // profile now says one thing and every score still reflects the old one.
  // Reporting it as success would leave a stale feed looking deliberate.
  if (rescoreError) {
    return {
      error: `Saved, but rescoring failed (${rescoreError}). Your scores still reflect the old profile — save again to retry.`,
      fieldErrors: {},
      rescored: 0,
    };
  }

  return { error: null, fieldErrors: {}, rescored };
}
