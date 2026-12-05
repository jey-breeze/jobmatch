import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { selectAll } from '@/lib/supabase/pages';

/**
 * Dream company boards, fresher at no extra cost (docs/DREAM-COMPANIES-PLAN.md).
 * No new scheduled runs: GitHub Actions' free minutes are nearly spent. Instead
 * every ingest run fetches these boards first (`dreamSourceIds`), and opening
 * Home re-fetches the viewer's own when they're more than two hours old
 * (`refreshDreamBoards` in dream-refresh.ts, kept apart because scoring loads
 * the server-only Claude client, which the GitHub worker can't). Boards are
 * shared, so one visit refreshes a company for everyone who picked it. Service
 * role: called by the worker and from Home's `after()`, never with a user's
 * session.
 */

/**
 * The job boards of every company anyone has picked, for the ingest worker to
 * fetch first. Requests for companies Weavio doesn't track have no board yet.
 */
export async function dreamSourceIds(supabase: SupabaseClient<Database>): Promise<Set<string>> {
  // Every page: PostgREST stops at 1,000 rows without saying so.
  const { data: picks, error } = await selectAll((from, to) =>
    supabase.from('dream_companies').select('company_id').not('company_id', 'is', null).order('id').range(from, to),
  );
  if (error) throw new Error(`dreamSourceIds: failed to load dream companies: ${error.message}`);
  const companyIds = [...new Set((picks ?? []).flatMap((p) => (p.company_id ? [p.company_id] : [])))];
  return new Set(await boardsFor(supabase, companyIds));
}

export async function boardsFor(supabase: SupabaseClient<Database>, companyIds: string[]): Promise<string[]> {
  const boards: string[] = [];
  // In chunks, so a long list never makes an over-long request URL.
  for (let i = 0; i < companyIds.length; i += 200) {
    const { data, error } = await supabase
      .from('companies')
      .select('job_source_id')
      .in('id', companyIds.slice(i, i + 200))
      .not('job_source_id', 'is', null);
    if (error) throw new Error(`dream boards: failed to load companies: ${error.message}`);
    boards.push(...(data ?? []).flatMap((c) => (c.job_source_id ? [c.job_source_id] : [])));
  }
  return boards;
}

