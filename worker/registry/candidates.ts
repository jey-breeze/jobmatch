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
import type { DiscoverablePlatform, DiscoveredSlug } from './discover';
import { validateBoard, type ValidationOutcome } from './resolve';

/** Which pipeline created a `companies` row — mirrors the
 * `company_discovery_source` Postgres enum (src/lib/db.ts). */
export type DiscoverySource = Database['public']['Enums']['company_discovery_source'];

export async function loadBlockList(supabase: SupabaseClient<Database>): Promise<BlockListEntry[]> {
  const { data, error } = await supabase
    .from('agency_block_list')
    .select('name_normalized, ats_slug, domain');
  if (error) throw new Error(`loadBlockList: ${error.message}`);
  return data ?? [];
}

// PostgREST caps a response at 1000 rows regardless of table size — an
// unpaginated select silently truncates rather than erroring. Verified live:
// with 1866 rows in `companies`, a plain select returned exactly 1000. That
// meant every caller's "already known" set was missing ~46% of real
// companies, so runs kept re-discovering (and re-validating) companies they
// already had, relying entirely on the unique-index collision to catch it at
// insert time rather than skipping them up front.
const POSTGREST_PAGE_SIZE = 1000;

export async function existingSlugs(supabase: SupabaseClient<Database>): Promise<Set<string>> {
  const seen = new Set<string>();
  let from = 0;
  for (;;) {
    const { data, error } = await supabase
      .from('companies')
      .select('ats_platform, ats_slug')
      .not('ats_slug', 'is', null)
      .range(from, from + POSTGREST_PAGE_SIZE - 1);
    if (error) throw new Error(`existingSlugs: ${error.message}`);
    for (const c of data ?? []) seen.add(`${c.ats_platform}:${c.ats_slug}`);
    if (!data || data.length < POSTGREST_PAGE_SIZE) break;
    from += POSTGREST_PAGE_SIZE;
  }
  return seen;
}

export interface ProcessCandidatesResult {
  valid: number;
  dead: number;
  transient: number;
  allowed: number;
  pending: number;
  blocked: number;
  inserted: number;
  /** Per-candidate outcomes, in processing order — lets callers (e.g.
   * seed-list.ts) post-process which slugs were confirmed-missing vs merely
   * inconclusive this run. */
  results: Array<{ platform: DiscoverablePlatform; slug: string; outcome: ValidationOutcome }>;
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
  discoveredVia: DiscoverySource,
): Promise<ProcessCandidatesResult> {
  const counts: ProcessCandidatesResult = {
    valid: 0,
    dead: 0,
    transient: 0,
    allowed: 0,
    pending: 0,
    blocked: 0,
    inserted: 0,
    results: [],
  };

  for (const { platform, slug } of candidates) {
    const validation = await validateBoard(fetcher, platform, slug);
    counts.results.push({ platform, slug, outcome: validation.outcome });

    if (validation.outcome === 'transient_error') {
      // Ambiguous failure (rate-limit, timeout, network blip, malformed
      // body). Do NOT insert a companies row — that would make
      // existingSlugs() skip this slug forever, permanently locking out a
      // company that might really be on this platform. Leave it untouched
      // so a future run retries it.
      counts.transient++;
      continue;
    }

    if (validation.outcome === 'not_found') {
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
        discovered_via: discoveredVia,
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
      discovered_via: discoveredVia,
    });
    if (!error) {
      counts.inserted++;
    } else if (error.code === '23505') {
      // Unique-violation on (ats_platform, ats_slug): another run (e.g. a
      // concurrent discover/seed run also finding the same well-known
      // company) inserted this exact row first. Not a failure — the board
      // is genuinely captured, just by someone else. Verified live: every
      // instance of this checked out as resolved+allowed+promoted already.
      console.log(`[candidates] ${platform}:${slug} already captured by a concurrent run`);
    } else {
      // Any other error is a real, unexpected failure: a confirmed-valid
      // board silently never gets recorded (and never retried, since it's
      // not "unreachable" either). This used to be swallowed entirely.
      console.error(`[candidates] insert failed for ${platform}:${slug}: ${error.message}`);
    }
  }

  return counts;
}
