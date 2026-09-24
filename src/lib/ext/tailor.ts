import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { buildResumeDocx, DOCX_MIME } from '@/lib/documents/docx';
import { buildResumePdf, PDF_MIME } from '@/lib/documents/pdf';
import { claimEntitlement } from '@/lib/entitlements/claim';
import { allows } from '@/lib/entitlements/limits';
import { planForUser } from '@/lib/entitlements/plan';
import { isLlmEnabled } from '@/lib/llm';
import { claimLlmCalls } from '@/lib/matching/llmBudget';
import { tailorResumeForUser, type TailorMode } from '@/lib/resume/tailor';
import type { ResumeFormat, TailorFailureCode } from './protocol';

/**
 * A tailored résumé file for the browser extension (extension plan Step 2.4).
 *
 * Every cheap refusal comes before the one expensive step, so a refused
 * request never spends the user's LLM budget: plan (Pro / lifetime), the job
 * in this user's feed, a résumé on file, AI configured, then the daily LLM
 * claim, then the tailor itself (about a minute on Sonnet) and the file.
 *
 * The tailor is the Resume Studio's own (`tailorResumeForUser`), so the
 * extension's résumé is the Studio's résumé, saved to the user's documents the
 * same way; the file builders are the Studio's too (documents/docx.ts, pdf.ts).
 * Runs with the service client; every read and write is scoped to `userId`.
 */

type ServiceClient = SupabaseClient<Database>;

export interface TailorRequest {
  jobId: string;
  mode: TailorMode;
  format: ResumeFormat;
}

export type TailoredFile =
  | {
      ok: true;
      bytes: Uint8Array;
      mime: string;
      filename: string;
      atsScore: number;
      documentId: string | null;
    }
  | { ok: false; status: number; error: TailorFailureCode; message: string };

const fail = (status: number, error: TailorFailureCode, message: string): TailoredFile => ({
  ok: false,
  status,
  error,
  message,
});

/** `Jordan_Alvarez_Resume_Acme.pdf`: ASCII letters, digits and underscores only. */
export function resumeFilename(name: string | null | undefined, company: string | null | undefined, format: ResumeFormat) {
  const part = (s: string | null | undefined) =>
    (s ?? '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40);
  const pieces = [part(name), 'Resume', part(company)].filter(Boolean);
  return `${pieces.join('_')}.${format}`;
}

export async function tailorForExtension(
  supabase: ServiceClient,
  userId: string,
  { jobId, mode, format }: TailorRequest,
): Promise<TailoredFile> {
  // 1. Plan. Beta has the Studio's tailor; the extension's is Pro / lifetime.
  const plan = await planForUser(supabase, userId);
  if (!allows(plan, 'extension_tailor')) {
    return fail(402, 'upgrade', 'Tailoring from the extension is part of Weave Pro.');
  }

  // 2. A job in this user's feed. The service client bypasses RLS, and a
  // captured job is private to whoever captured it, so this is the check.
  const [match, resume, job] = await Promise.all([
    supabase.from('job_matches').select('job_id').eq('user_id', userId).eq('job_id', jobId).maybeSingle(),
    supabase.from('resumes').select('id').eq('user_id', userId).limit(1).maybeSingle(),
    supabase.from('jobs').select('company').eq('id', jobId).maybeSingle(),
  ]);
  if (match.error || resume.error || job.error) {
    throw new Error(`tailor preflight failed: ${(match.error ?? resume.error ?? job.error)?.message}`);
  }
  if (!match.data) return fail(404, 'not_found', 'Save this job to Weave first.');

  // 3. Something to tailor, and a way to tailor it.
  if (!resume.data) return fail(409, 'no_resume', 'Upload your résumé in Weave first.');
  if (!isLlmEnabled()) return fail(503, 'unavailable', 'Tailoring is not available right now.');

  // 4. Spend: the plan's allowance (unmetered on Pro today), then today's LLM
  // ceiling, the backstop against a runaway client.
  const entitlement = await claimEntitlement(supabase, userId, 'extension_tailor', 1);
  if (entitlement.granted < 1) {
    return fail(429, 'limit', 'You’ve used this month’s tailored résumés.');
  }
  const budget = await claimLlmCalls(supabase, userId, 1);
  if (budget.granted < 1) {
    if (budget.error) console.error(`[ext-tailor] LLM claim failed for ${userId}: ${budget.error}`);
    return fail(429, 'limit', 'You’ve reached today’s limit for AI features. Try again tomorrow.');
  }

  // 5. The tailor, then the file.
  const result = await tailorResumeForUser(supabase, userId, jobId, mode);
  if ('error' in result) {
    console.error(`[ext-tailor] tailor failed for ${userId} on ${jobId}: ${result.error}`);
    return fail(502, 'tailor_failed', 'Tailoring didn’t finish. Try again in a moment.');
  }
  const { content, documentId } = result;
  const bytes = format === 'pdf' ? await buildResumePdf(content) : await buildResumeDocx(content);

  return {
    ok: true,
    bytes,
    mime: format === 'pdf' ? PDF_MIME : DOCX_MIME,
    filename: resumeFilename(content.header?.name, job.data?.company, format),
    atsScore: content.ats_score,
    documentId,
  };
}
