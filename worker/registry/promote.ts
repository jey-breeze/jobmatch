/**
 * Promote `allowed` + `resolved` companies to global job_sources (§5b), so the
 * existing runner fetches them through the existing adapters. No parallel
 * fetch/load path — this only creates the source row and links it back.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { DiscoverablePlatform } from './discover';

type CompanyRow = Database['public']['Tables']['companies']['Row'];

/** Adapter config for a company board, keyed by the ATS platform. */
function sourceConfigFor(platform: DiscoverablePlatform, slug: string, name: string): {
  type: Database['public']['Enums']['job_source_type'];
  config: Record<string, string>;
} {
  switch (platform) {
    case 'greenhouse':
      return { type: 'greenhouse', config: { board_token: slug } };
    case 'lever':
      return { type: 'lever', config: { company: slug, company_name: name } };
    case 'ashby':
      return { type: 'ashby', config: { board_name: slug, company_name: name } };
  }
}

export interface PromoteResult {
  promoted: number;
  skipped: number;
}

/**
 * For each allowed+resolved company without a source yet, create a global
 * job_source and link it via companies.job_source_id. Idempotent: companies
 * already linked are skipped.
 */
export async function promoteAllowedCompanies(
  supabase: SupabaseClient<Database>,
): Promise<PromoteResult> {
  const { data: companies, error } = await supabase
    .from('companies')
    .select('*')
    .eq('review_status', 'allowed')
    .eq('resolution_status', 'resolved')
    .is('job_source_id', null);

  if (error) throw new Error(`promoteAllowedCompanies: load failed: ${error.message}`);

  let promoted = 0;
  let skipped = 0;

  for (const company of (companies ?? []) as CompanyRow[]) {
    const platform = company.ats_platform;
    const slug = company.ats_slug;
    if (platform === null || slug === null || platform === 'none') {
      skipped++;
      continue;
    }
    // Only greenhouse/lever/ashby have adapters today.
    if (platform !== 'greenhouse' && platform !== 'lever' && platform !== 'ashby') {
      skipped++;
      continue;
    }

    const { type, config } = sourceConfigFor(platform, slug, company.name);

    const { data: source, error: insertError } = await supabase
      .from('job_sources')
      .insert({ user_id: null, name: `${company.name} (${platform})`, type, config, active: true })
      .select('id')
      .single();

    if (insertError || !source) {
      skipped++;
      continue;
    }

    await supabase.from('companies').update({ job_source_id: source.id }).eq('id', company.id);
    promoted++;
  }

  return { promoted, skipped };
}
