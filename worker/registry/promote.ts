/**
 * Promote `allowed` + `resolved` companies to global job_sources (§5b), so the
 * existing runner fetches them through the existing adapters. No parallel
 * fetch/load path — this only creates the source row and links it back.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { workdaySiteFromSlug } from '@/lib/ingestion/board-url';
import type { DiscoverablePlatform, DiscoveredSlug } from './discover';

type CompanyRow = Database['public']['Tables']['companies']['Row'];

// Same PostgREST 1000-row cap as existingSlugs()/runIngestionForGlobalSources
// (both fixed earlier). Not yet triggered here -- the backlog was 74 rows at
// last check -- but this query has no natural ceiling as the companies table
// grows, so it gets the same defensive pagination rather than waiting to hit
// the cap for real.
const POSTGREST_PAGE_SIZE = 1000;

/** Adapter config for a company board, keyed by the ATS platform. */
function sourceConfigFor(platform: DiscoverablePlatform, slug: string, name: string): {
  type: Database['public']['Enums']['job_source_type'];
  config: Record<string, string>;
  /** The source's display name, when the company name (the slug) isn't one. */
  label?: string;
} | null {
  switch (platform) {
    case 'greenhouse':
      return { type: 'greenhouse', config: { board_token: slug } };
    case 'lever':
      return { type: 'lever', config: { company: slug, company_name: name } };
    case 'ashby':
      return { type: 'ashby', config: { board_name: slug, company_name: name } };
    case 'workday': {
      // No company_name: the companies row's name is the slug, and the adapter
      // derives the brand from the employer Workday reports (workdayEmployer),
      // the same way a capture of the same posting does, so fingerprints match.
      const site = workdaySiteFromSlug(slug);
      if (!site) return null;
      return { type: 'workday', config: { site_url: site.siteUrl }, label: site.tenant };
    }
  }
}

export interface PromoteResult {
  /** Total promoted in this sweep -- includes backlog from other runs, not
   * just this caller's own candidates (promotion always sweeps the whole
   * table, since a company can be resolved by one run and left unpromoted
   * until a later one -- see ownPromoted/backlogPromoted for the split). */
  promoted: number;
  /** Of `promoted`, how many match a (platform, slug) this run's own
   * `ownCandidates` list actually attempted -- this run's real contribution. */
  ownPromoted: number;
  /** Of `promoted`, how many were already resolved+allowed+unpromoted before
   * this run started (backlog from a prior or concurrent run's leftovers). */
  backlogPromoted: number;
  skipped: number;
}

/**
 * For each allowed+resolved company without a source yet, create a global
 * job_source and link it via companies.job_source_id. Idempotent: companies
 * already linked are skipped.
 *
 * `ownCandidates` is this run's own (platform, slug) list -- required, not
 * optional, so a caller can't accidentally lose the own/backlog split. It's
 * only used to classify what gets logged; every eligible company still gets
 * promoted regardless of whether it's in this list.
 */
export async function promoteAllowedCompanies(
  supabase: SupabaseClient<Database>,
  ownCandidates: DiscoveredSlug[],
): Promise<PromoteResult> {
  const ownKeys = new Set(ownCandidates.map((c) => `${c.platform}:${c.slug}`));

  const companies: CompanyRow[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await supabase
      .from('companies')
      .select('*')
      .eq('review_status', 'allowed')
      .eq('resolution_status', 'resolved')
      .is('job_source_id', null)
      .range(from, from + POSTGREST_PAGE_SIZE - 1);
    if (error) throw new Error(`promoteAllowedCompanies: load failed: ${error.message}`);
    companies.push(...(data ?? []));
    if (!data || data.length < POSTGREST_PAGE_SIZE) break;
    from += POSTGREST_PAGE_SIZE;
  }

  let promoted = 0;
  let ownPromoted = 0;
  let backlogPromoted = 0;
  let skipped = 0;

  for (const company of companies) {
    const platform = company.ats_platform;
    const slug = company.ats_slug;
    if (platform === null || slug === null || platform === 'none') {
      skipped++;
      continue;
    }
    // Platforms with an adapter and a discovery path.
    if (platform !== 'greenhouse' && platform !== 'lever' && platform !== 'ashby' && platform !== 'workday') {
      skipped++;
      continue;
    }

    const planned = sourceConfigFor(platform, slug, company.name);
    if (!planned) {
      skipped++;
      continue;
    }
    const { type, config, label } = planned;

    const { data: source, error: insertError } = await supabase
      .from('job_sources')
      .insert({ user_id: null, name: `${label ?? company.name} (${platform})`, type, config, active: true })
      .select('id')
      .single();

    if (insertError || !source) {
      skipped++;
      continue;
    }

    await supabase.from('companies').update({ job_source_id: source.id }).eq('id', company.id);
    promoted++;
    if (ownKeys.has(`${platform}:${slug}`)) {
      ownPromoted++;
    } else {
      backlogPromoted++;
    }
  }

  return { promoted, ownPromoted, backlogPromoted, skipped };
}
