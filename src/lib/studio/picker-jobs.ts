import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { StudioPickerJob } from '@/lib/types';
import { selectAll } from '@/lib/supabase/pages';
import { orderBySaveTime, orderInterviews } from './picker-order';

/**
 * The jobs each Studio tool offers in its picker, read with the user's own
 * client so RLS scopes every row to them.
 */

type Supabase = SupabaseClient<Database>;

/**
 * Saved jobs not yet applied to, most recently saved first. Status comes from
 * the job_feed view (`save` means saved and not applied), never recomputed.
 */
export async function savedJobsToTailor(
  supabase: Supabase,
  userId: string,
): Promise<{ jobs: StudioPickerJob[]; error: string | null }> {
  const [feed, saves] = await Promise.all([
    selectAll((from, to) =>
      supabase
        .from('job_feed')
        .select('job_id, title, company')
        .eq('user_id', userId)
        .eq('status', 'save')
        .order('job_id', { ascending: true })
        .range(from, to),
    ),
    selectAll((from, to) =>
      supabase
        .from('decisions')
        .select('job_id, created_at')
        .eq('user_id', userId)
        .in('action', ['save', 'approve'])
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to),
    ),
  ]);
  if (feed.error) return { jobs: [], error: `Couldn't load your saved jobs: ${feed.error.message}` };
  if (saves.error) return { jobs: [], error: `Couldn't load your saved jobs: ${saves.error.message}` };

  // Newest first, so the first time a job appears is its latest save.
  const savedAt = new Map<string, string>();
  for (const d of saves.data) if (!savedAt.has(d.job_id)) savedAt.set(d.job_id, d.created_at);

  const jobs: StudioPickerJob[] = [];
  for (const row of feed.data) {
    if (!row.job_id || !row.title || !row.company) continue;
    jobs.push({ jobId: row.job_id, title: row.title, company: row.company, applicationId: null });
  }
  return { jobs: orderBySaveTime(jobs, savedAt), error: null };
}

/** Applications at the interview stage, soonest next step first. */
export async function interviewJobs(
  supabase: Supabase,
  userId: string,
): Promise<{ jobs: StudioPickerJob[]; error: string | null }> {
  const { data: apps, error } = await supabase
    .from('applications')
    .select('id, job_id, next_action_date, updated_at')
    .eq('user_id', userId)
    .eq('stage', 'interview')
    .not('job_id', 'is', null);
  if (error) return { jobs: [], error: `Couldn't load your interviews: ${error.message}` };
  if (!apps || apps.length === 0) return { jobs: [], error: null };

  const ids = [...new Set(apps.map((a) => a.job_id).filter((id): id is string => id !== null))];
  const { data: jobRows, error: jobsError } = await supabase.from('jobs').select('id, title, company').in('id', ids);
  if (jobsError) return { jobs: [], error: `Couldn't load your interviews: ${jobsError.message}` };
  const byId = new Map((jobRows ?? []).map((j) => [j.id, j]));

  const ordered = orderInterviews(
    apps.map((a) => ({ ...a, nextActionDate: a.next_action_date, updatedAt: a.updated_at })),
  );
  const jobs: StudioPickerJob[] = [];
  for (const a of ordered) {
    const job = a.job_id ? byId.get(a.job_id) : undefined;
    if (!job) continue;
    jobs.push({ jobId: job.id, title: job.title, company: job.company, applicationId: a.id });
  }
  return { jobs, error: null };
}
