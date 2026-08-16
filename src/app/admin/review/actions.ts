'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '../guard';
import { normalizeCompanyName } from '@/lib/ingestion/agency-gate';

export interface ReviewActionResult {
  error: string | null;
}

/**
 * Approve a pending company. It becomes `allowed` and the worker ingests it on
 * the next run (§4d). Writes go through the user session, so the admin-only RLS
 * on `companies` is the real enforcement; requireAdmin() is defense-in-depth.
 */
export async function allowCompany(companyId: string): Promise<ReviewActionResult> {
  await requireAdmin();
  if (!companyId) return { error: 'Missing company id.' };

  const supabase = await createClient();
  const { error } = await supabase
    .from('companies')
    .update({ review_status: 'allowed' })
    .eq('id', companyId);

  if (error) return { error: error.message };
  revalidatePath('/admin/review');
  return { error: null };
}

/**
 * Block a pending company: mark it `blocked` (never ingested) AND add it to the
 * block list so it never re-queues, matched by normalized name + slug + domain
 * (§4d). Both writes are admin-only via RLS.
 */
export async function blockCompany(companyId: string): Promise<ReviewActionResult> {
  await requireAdmin();
  if (!companyId) return { error: 'Missing company id.' };

  const supabase = await createClient();

  const { data: company, error: loadError } = await supabase
    .from('companies')
    .select('name, name_normalized, ats_slug, domain')
    .eq('id', companyId)
    .maybeSingle();

  if (loadError) return { error: loadError.message };
  if (!company) return { error: 'Company not found.' };

  const { error: blockError } = await supabase.from('agency_block_list').insert({
    label: company.name,
    name_normalized: company.name_normalized || normalizeCompanyName(company.name),
    ats_slug: company.ats_slug,
    domain: company.domain,
  });
  if (blockError) return { error: `Failed to add to block list: ${blockError.message}` };

  const { error: statusError } = await supabase
    .from('companies')
    .update({ review_status: 'blocked' })
    .eq('id', companyId);
  if (statusError) return { error: statusError.message };

  revalidatePath('/admin/review');
  return { error: null };
}
