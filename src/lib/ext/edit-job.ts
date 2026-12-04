import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { pageToIngestedJob } from '@/lib/ingestion/capture';
import { parseSalaryInput } from '@/lib/ingestion/normalize';
import { jobRowFor } from '@/lib/ingestion/runner';
import { CAPTURED_ORIGIN } from '@/lib/types';
import { manualJob, type ManualFields } from './job-edits';
import { llmClaimer, rescoreForUser } from './save-capture';

/**
 * Editing a job after it's in Weavio: the title, company, location, link,
 * pay and description of a job the person saved from a page (the extension)
 * or added by hand.
 *
 * Only those jobs, and only while they're the person's alone:
 * - A listing from a job board is shared by everyone and shows what the
 *   employer posted; its own feed keeps it current.
 * - A private save that someone else also saved is one row for both of them,
 *   and one person's edit must not change the other's job.
 *
 * The edit rewrites the row in place with the same derivation ingestion uses
 * (`jobRowFor`: storable text, remote mode, deal-breaker flags, the stated
 * facts), clears what was read from the old text (the synopsis and
 * requirements, and this person's requirement check) so it's read again, and
 * rescores the job for them. Runs with the service client; every read and
 * write is scoped to the job and `userId`.
 */

type ServiceClient = SupabaseClient<Database>;

/** The job's details as the edit form shows them. Pay comes as numbers; the form writes it out. */
export interface EditableJob {
  title: string;
  company: string;
  location: string | null;
  url: string;
  description: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
}

export type EditableResult = { ok: true; job: EditableJob } | { ok: false; message: string };
export type EditResult = { ok: true } | { ok: false; message: string };

const NOT_FOUND = 'This job isn’t in your Weavio.';
const BOARD_LISTING =
  'This job comes from a job board, so it shows what the employer posted and can’t be edited. Add it by hand to keep your own version.';
const SHARED_SAVE =
  'Someone else saved this posting too, so it can’t be changed for both of you. Add it by hand to keep your own version.';

/**
 * Whether the person may edit the job, and its current details. Null-free
 * answers: a reason they can't, in their terms, or the details.
 */
export async function editableJob(supabase: ServiceClient, userId: string, jobId: string): Promise<EditableResult> {
  const [{ data: job, error: jobError }, { data: matches, error: matchError }] = await Promise.all([
    supabase
      .from('jobs')
      .select('source_type, title, company, location, url, description, salary_min, salary_max, salary_currency, salary_period')
      .eq('id', jobId)
      .maybeSingle(),
    supabase.from('job_matches').select('user_id').eq('job_id', jobId).limit(2),
  ]);
  if (jobError) throw new Error(`reading the job failed: ${jobError.message}`);
  if (matchError) throw new Error(`reading who saved the job failed: ${matchError.message}`);

  const owners = (matches ?? []).map((m) => m.user_id);
  if (!job || !owners.includes(userId)) return { ok: false, message: NOT_FOUND };
  if (job.source_type !== CAPTURED_ORIGIN) return { ok: false, message: BOARD_LISTING };
  if (owners.some((id) => id !== userId)) return { ok: false, message: SHARED_SAVE };

  return {
    ok: true,
    job: {
      title: job.title,
      company: job.company,
      location: job.location,
      url: job.url,
      description: job.description,
      salaryMin: job.salary_min,
      salaryMax: job.salary_max,
      salaryCurrency: job.salary_currency,
      salaryPeriod: job.salary_period,
    },
  };
}

export async function editSavedJob(
  supabase: ServiceClient,
  userId: string,
  jobId: string,
  fields: ManualFields,
): Promise<EditResult> {
  const allowed = await editableJob(supabase, userId, jobId);
  if (!allowed.ok) return allowed;

  const check = manualJob(fields);
  if (!check.ok) return check;

  const { data: current, error: currentError } = await supabase
    .from('jobs')
    .select('company_id, posted_at')
    .eq('id', jobId)
    .single();
  if (currentError) throw new Error(`reading the job failed: ${currentError.message}`);

  // The same mapping a capture goes through, so the edited job is normalized
  // (description cleaned, pay read from it, remote mode) exactly like a saved one.
  const mapped = pageToIngestedJob({ ...check.job, datePosted: current.posted_at });
  if (!mapped.ok) return { ok: false, message: mapped.message };
  let job = mapped.job;

  const typedPay = fields.salary.trim();
  if (typedPay) {
    const pay = parseSalaryInput(typedPay);
    if (!pay) {
      return {
        ok: false,
        message: 'Weavio couldn’t read that salary. Try a figure or a range, like $120,000 – $150,000 or $40/hr.',
      };
    }
    job = { ...job, salary_min: pay.min, salary_max: pay.max, salary_currency: pay.currency, salary_period: pay.period };
  }

  // Everything ingestion would store for this posting, minus what identifies
  // where and when it was found, which an edit doesn't change.
  const full = jobRowFor(job, current.company_id);
  const row: Partial<typeof full> = { ...full };
  delete row.source_type;
  delete row.company_id;
  delete row.posted_at;
  const { error: updateError } = await supabase
    .from('jobs')
    .update({ ...row, synopsis: null, requirements: null })
    .eq('id', jobId)
    .eq('source_type', CAPTURED_ORIGIN);
  if (updateError) {
    // jobs.fingerprint is unique: another saved job already has this title,
    // company and location.
    if (updateError.code === '23505') {
      return { ok: false, message: 'Weavio already has a job with this title, company and location.' };
    }
    throw new Error(`saving the edit failed: ${updateError.message}`);
  }

  // The requirement check was against the old text; it's read again.
  const { error: verdictError } = await supabase
    .from('requirement_verdicts')
    .delete()
    .eq('user_id', userId)
    .eq('job_id', jobId);
  if (verdictError) console.error(`[edit-job] clearing the requirement check for ${jobId} failed: ${verdictError.message}`);

  await rescoreForUser(supabase, userId, jobId, llmClaimer(supabase, userId));
  return { ok: true };
}
