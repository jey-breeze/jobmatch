import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { DreamCompany } from '@/lib/types';
import { companyLabel } from './dream-companies';

/**
 * The signed-in person's dream companies, oldest first, with names and open
 * role counts. Reads through `my_dream_companies()`, because `companies` is
 * admin-only and the function returns names and counts and nothing else.
 */
export async function loadDreamCompanies(supabase: SupabaseClient<Database>): Promise<DreamCompany[]> {
  const { data, error } = await supabase.rpc('my_dream_companies');
  if (error) throw new Error(`Couldn’t load your dream companies: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id,
    companyId: row.company_id,
    name: row.requested_name ?? companyLabel(row.name),
    requestedName: row.requested_name,
    openJobs: row.open_jobs,
    hasBoard: row.has_board,
    createdAt: row.created_at,
  }));
}

/** The tracked companies in a list, for ranking and badges. Requests have no jobs yet. */
export function dreamCompanyIds(list: readonly DreamCompany[]): Set<string> {
  return new Set(list.flatMap((d) => (d.companyId ? [d.companyId] : [])));
}
