'use server';

import { revalidatePath } from 'next/cache';
import { createClient, getUser } from '@/lib/supabase/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import type { Json } from '@/lib/db';
import type { ResumeSignal } from '@/lib/types';
import { extractText } from '@/lib/resume/extract';
import { parseResumeText } from '@/lib/resume/parse';
import { rescoreExistingMatches } from '@/lib/matching/score';
import { looksLikeScan, parseResumeFromScan } from '@/lib/resume/ocr';
import { claimLlmCalls, OCR_DAILY_CALL_CAP } from '@/lib/matching/llmBudget';

export type ActionResult = { ok: true } | { ok: false; error: string };

/** Throws when there is no session, so callers can report an expired login. */
async function requireUser() {
  const user = await getUser();
  if (!user) throw new Error('Not signed in');
  return user;
}

// ---------------------------------------------------------------- resume upload

export interface ResumeSummary {
  id: string;
  file_name: string | null;
  parse_status: string;
}

export type UploadResumeResult =
  | {
      ok: true;
      resume: ResumeSummary;
      warning?: string;
      /** Parsed career signal — what onboarding shows the user to confirm. */
      signal?: ResumeSignal;
      /** How it was read: embedded text, or a visual read of a scan. */
      parsedBy?: 'text' | 'ocr';
    }
  | { ok: false; error: string };

/**
 * Reads a résumé into a ResumeSignal, falling back to a visual read when the
 * file carries no usable text layer.
 *
 * A scanned or photographed PDF extracts to (near) nothing, which would send a
 * perfectly readable file to the "we couldn't read that" screen. OCR is only
 * reached in that case, is capped per user per day, and is claimed through the
 * service-role client because `claim_llm_calls` is not executable by a user
 * session — so re-uploading cannot raise the ceiling (docs/SECURITY.md).
 */
async function readResume(
  userId: string,
  bytes: ArrayBuffer,
  mimeType: string,
): Promise<{ text: string; signal: ResumeSignal; parsedBy: 'text' | 'ocr' }> {
  const text = await extractText(bytes, mimeType);

  const isPdf = mimeType.toLowerCase().includes('pdf');
  if (!isPdf || !looksLikeScan(text)) {
    const { signal } = await parseResumeText(text);
    return { text, signal, parsedBy: 'text' };
  }

  if (hasServiceRole()) {
    const claim = await claimLlmCalls(createServiceClient(), userId, 1, OCR_DAILY_CALL_CAP);
    if (claim.error) {
      // The message below tells the user their résumé is an unreadable scan.
      // That is true when OCR was tried and failed, and a lie when OCR was
      // never reachable, so the two cannot share a path.
      throw new Error(
        'We could not reach the service that reads scanned résumés. Please try again in a moment.',
      );
    }
    if (claim.granted >= 1) {
      const ocr = await parseResumeFromScan(bytes);
      if (ocr) {
        console.info(`[resume] read a scanned PDF via ${ocr.model}`);
        return { text, signal: ocr.signal, parsedBy: 'ocr' };
      }
    }
  }

  // OCR unavailable or unsuccessful. Throwing here is deliberate: the caller
  // records parse_status 'failed', which is what drives the designed
  // parse-failure screen — better than silently storing an empty signal.
  throw new Error(
    "It looks like a scan, so there's no text for us to read.",
  );
}

const MAX_RESUME_BYTES = 10 * 1024 * 1024;
const PDF_MIME = 'application/pdf';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function inferMimeType(file: File): string | null {
  if (file.type === PDF_MIME || file.type === DOCX_MIME) return file.type;
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return PDF_MIME;
  if (name.endsWith('.docx')) return DOCX_MIME;
  return null;
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
  return cleaned.slice(-120) || 'resume';
}

/**
 * Uploads a resume to the `resumes` storage bucket at `{user.id}/{timestamp}-{filename}`,
 * records it in `resumes`, extracts + parses it, and deactivates any previous resume.
 * Parse failures do not fail the upload — they're recorded on the row and returned as
 * a warning so the app stays usable.
 */
export async function uploadResume(formData: FormData): Promise<UploadResumeResult> {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch {
    return { ok: false, error: 'Your session expired. Please sign in again.' };
  }

  const file = formData.get('resume');
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: 'Choose a PDF or DOCX file first.' };
  }
  if (file.size > MAX_RESUME_BYTES) {
    return { ok: false, error: 'That file is larger than 10MB. Choose a smaller file.' };
  }
  const mimeType = inferMimeType(file);
  if (!mimeType) {
    return { ok: false, error: 'Only PDF or DOCX resumes are supported.' };
  }

  const supabase = await createClient();
  const path = `${userId}/${Date.now()}-${sanitizeFileName(file.name || 'resume')}`;
  const bytes = await file.arrayBuffer();

  const { error: uploadError } = await supabase.storage.from('resumes').upload(path, bytes, {
    contentType: mimeType,
    upsert: false,
  });
  if (uploadError) {
    return { ok: false, error: `Upload failed: ${uploadError.message}` };
  }

  await supabase
    .from('resumes')
    .update({ is_active: false })
    .eq('user_id', userId)
    .eq('is_active', true);

  const { data: resumeRow, error: insertError } = await supabase
    .from('resumes')
    .insert({
      user_id: userId,
      file_path: path,
      file_name: file.name || null,
      mime_type: mimeType,
      parse_status: 'pending',
      is_active: true,
    })
    .select('id, file_name, parse_status')
    .single();

  if (insertError || !resumeRow) {
    return {
      ok: false,
      error: `Resume uploaded, but we could not save the record: ${insertError?.message ?? 'unknown error'}`,
    };
  }

  try {
    const { text, signal, parsedBy } = await readResume(userId, bytes, mimeType);
    const { error: parsedUpdateError } = await supabase
      .from('resumes')
      .update({
        raw_text: text,
        parsed: signal as unknown as Json,
        parse_status: 'parsed',
        parse_error: null,
      })
      .eq('id', resumeRow.id);

    if (!parsedUpdateError) await rescoreAfterResumeChange(supabase, userId);

    revalidatePath('/onboarding');
    revalidatePath('/settings');
    revalidatePath('/feed');

    if (parsedUpdateError) {
      return {
        ok: true,
        resume: { ...resumeRow, parse_status: 'pending' },
        warning: `Resume uploaded, but saving the parsed data failed: ${parsedUpdateError.message}`,
      };
    }

    return { ok: true, resume: { ...resumeRow, parse_status: 'parsed' }, signal, parsedBy };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown parsing error.';
    await supabase
      .from('resumes')
      .update({ parse_status: 'failed', parse_error: message })
      .eq('id', resumeRow.id);

    revalidatePath('/onboarding');
    revalidatePath('/settings');

    return {
      ok: true,
      resume: { ...resumeRow, parse_status: 'failed' },
      warning: `Resume uploaded, but we could not parse it: ${message}`,
    };
  }
}

/**
 * Bring existing matches in line with a résumé that just changed.
 *
 * The résumé feeds skills, experience and education matching, so a new one
 * makes every stored score stale. Nothing used to trigger this: scores were
 * only recomputed for NEW jobs, or on a decision. The result was a feed scored
 * against whatever résumé happened to be active when those rows were first
 * written — in practice, against no résumé at all, since the DOCX path had
 * never parsed. `skills_match` sat at a constant 0.5 across every match.
 *
 * A failure here is logged, not thrown: the résumé is saved and correct either
 * way, and the next decision will rescore. Losing the upload over a scoring
 * hiccup would be the worse trade.
 */
async function rescoreAfterResumeChange(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<void> {
  try {
    await rescoreExistingMatches(supabase, userId);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'unknown error';
    console.error(`[resume] rescore after résumé change failed: ${message}`);
  }
}

/** Upper bound on pasted résumé text — generous for a CV, cheap to reject. */
const MAX_PASTED_CHARS = 60_000;

/**
 * Parses a résumé the user pasted as text rather than uploading.
 *
 * Screen 01's second input. It replaced a LinkedIn URL import, which cannot be
 * built honestly: profile access needs LinkedIn's Partner Program (job
 * matching is not an approved use case) and scraping breaches their terms. The
 * paste box serves the same intent — a way in for someone without a file to
 * hand — and works today.
 *
 * The text is stored as a .txt in the same per-user folder as uploads, so it
 * behaves like any other résumé afterwards (Settings lists it, re-upload
 * replaces it) without needing file_path to become nullable.
 *
 * No OCR path here: pasted text is already text. If it is too short to be a
 * résumé we say so rather than parsing noise into a confident-looking profile.
 */
export async function saveResumeText(raw: string): Promise<UploadResumeResult> {
  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch {
    return { ok: false, error: 'Your session expired. Please sign in again.' };
  }

  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) {
    return { ok: false, error: 'Paste your résumé text first.' };
  }
  if (text.length > MAX_PASTED_CHARS) {
    return { ok: false, error: 'That is longer than we can read. Paste just the résumé itself.' };
  }
  if (looksLikeScan(text)) {
    return {
      ok: false,
      error: `That is only ${text.length} characters — too short to read as a résumé. Paste the whole thing, or upload the file instead.`,
    };
  }

  const supabase = await createClient();
  const path = `${userId}/${Date.now()}-pasted-resume.txt`;

  const { error: uploadError } = await supabase.storage
    .from('resumes')
    .upload(path, new Blob([text], { type: 'text/plain' }), {
      contentType: 'text/plain',
      upsert: false,
    });
  if (uploadError) {
    return { ok: false, error: `Could not save that text: ${uploadError.message}` };
  }

  await supabase
    .from('resumes')
    .update({ is_active: false })
    .eq('user_id', userId)
    .eq('is_active', true);

  const { signal } = await parseResumeText(text);

  const { data: resumeRow, error: insertError } = await supabase
    .from('resumes')
    .insert({
      user_id: userId,
      file_path: path,
      file_name: 'Pasted résumé',
      mime_type: 'text/plain',
      raw_text: text,
      parsed: signal as unknown as Json,
      parse_status: 'parsed',
      is_active: true,
    })
    .select('id, file_name, parse_status')
    .single();

  if (insertError || !resumeRow) {
    return {
      ok: false,
      error: `We read it, but could not save the record: ${insertError?.message ?? 'unknown error'}`,
    };
  }

  await rescoreAfterResumeChange(supabase, userId);

  revalidatePath('/onboarding');
  revalidatePath('/settings');
  revalidatePath('/feed');

  return { ok: true, resume: resumeRow, signal, parsedBy: 'text' };
}
