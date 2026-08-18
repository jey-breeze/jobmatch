/**
 * Shared per-candidate processing for both discovery (Common Crawl) and the
 * curated seed list (INGESTION-BUILD-SPEC §5). Both pipelines harvest slugs
 * differently but validate/classify/insert identically — this is the one
 * place that does it, so nothing forks into a parallel path.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import {
  classifyCompany,
  normalizeCompanyName,
  type BlockListEntry,
} from '@/lib/ingestion/agency-gate';
import type { PoliteFetcher } from '../fetch';
import type { DiscoveredSlug } from './discover';
import { validateBoard } from './resolve';

export async function loadBlockList(supabase: SupabaseClient<Database>): Promise<BlockListEntry[]> {
  const { data, error } = await supabase
    .from('agency_block_list')
    .select('name_normalized, ats_slug, domain');
  if (error) throw new Error(`loadBlockList: ${error.message}`);
  return data ?? [];
}

export async function existingSlugs(supabase: SupabaseClient<Database>): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('companies')
    .select('ats_platform, ats_slug')
    .not('ats_slug', 'is', null);
  if (error) throw new Error(`existingSlugs: ${error.message}`);
  return new Set((data ?? []).map((c) => `${c.ats_platform}:${c.ats_slug}`));
}

export interface ProcessCandidatesResult {
  valid: number;
  dead: number;
  allowed: number;
  pending: number;
  blocked: number;
  inserted: number;
}

/**
 * Validate each candidate against its ATS API, run it through the agency
 * gate, and insert a `companies` row. Shared by discover.ts (Common-Crawl
 * candidates) and seed.ts (curated candidates) — behavior must stay
 * identical between the two callers.
 */
export async function processCandidates(
  supabase: SupabaseClient<Database>,
  fetcher: PoliteFetcher,
  blockList: BlockListEntry[],
  candidates: DiscoveredSlug[],
): Promise<ProcessCandidatesResult> {
  const counts: ProcessCandidatesResult = {
    valid: 0,
    dead: 0,
    allowed: 0,
    pending: 0,
    blocked: 0,
    inserted: 0,
  };

  for (const { platform, slug } of candidates) {
    const validation = await validateBoard(fetcher, platform, slug);
    if (!validation.valid) {
      counts.dead++;
      // Record it as `unreachable` so `existingSlugs()` skips it on every
      // future run instead of re-validating (and re-throttling) the same
      // dead board forever. Common Crawl is a stale snapshot — a slug it
      // once saw can easily no longer resolve.
      await supabase.from('companies').insert({
        name: slug,
        name_normalized: normalizeCompanyName(slug),
        ats_platform: platform,
        ats_slug: slug,
        resolution_status: 'unreachable',
        last_checked_at: new Date().toISOString(),
      });
      continue;
    }
    counts.valid++;

    const classification = classifyCompany(
      { name: slug, ats_slug: slug, openRoleCount: validation.openRoleCount },
      blockList,
    );
    counts[classification.status]++;

    const { error } = await supabase.from('companies').insert({
      name: slug,
      name_normalized: normalizeCompanyName(slug),
      ats_platform: platform,
      ats_slug: slug,
      resolution_status: 'resolved',
      review_status: classification.status,
    });
    if (!error) counts.inserted++;
  }

  return counts;
}
