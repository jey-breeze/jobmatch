'use server';

import { revalidatePath } from 'next/cache';
import { uploadResume } from '@/app/onboarding/actions';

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
