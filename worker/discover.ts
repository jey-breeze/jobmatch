/**
 * `npm run discover` — company discovery entry point (INGESTION-BUILD-SPEC §5).
 *
 * 1. Harvest candidate slugs from Common Crawl for each ATS host.
 * 2. Skip slugs we already have as companies.
 * 3. Validate each new slug against its board (a Common-Crawl slug can be dead).
 * 4. Classify via the agency gate (block list + suspicion signals).
 * 5. Insert a companies row with resolution_status='resolved' and the gate's
 *    review_status.
 * 6. Promote the allowed ones to global job_sources.
 *
 * Runs in GitHub Actions (open egress), on a weekly cron.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import {
  classifyCompany,
  normalizeCompanyName,
  type BlockListEntry,
} from '@/lib/ingestion/agency-gate';
import { getWorkerClient } from './env';
import { PoliteFetcher } from './fetch';
import { discoverSlugs, type DiscoveredSlug } from './registry/discover';
import { validateBoard } from './registry/resolve';
import { promoteAllowedCompanies } from './registry/promote';

const LIMIT_PER_HOST = Number(process.env.DISCOVER_LIMIT_PER_HOST ?? 400);

async function loadBlockList(supabase: SupabaseClient<Database>): Promise<BlockListEntry[]> {
  const { data, error } = await supabase
    .from('agency_block_list')
    .select('name_normalized, ats_slug, domain');
  if (error) throw new Error(`loadBlockList: ${error.message}`);
  return data ?? [];
}

async function existingSlugs(supabase: SupabaseClient<Database>): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('companies')
    .select('ats_platform, ats_slug')
    .not('ats_slug', 'is', null);
  if (error) throw new Error(`existingSlugs: ${error.message}`);
  return new Set((data ?? []).map((c) => `${c.ats_platform}:${c.ats_slug}`));
}

async function main(): Promise<void> {
  const supabase = getWorkerClient();
  const fetcher = new PoliteFetcher();

  console.log('[discover] harvesting slugs from Common Crawl…');
  const discovered = await discoverSlugs(fetcher, { limitPerHost: LIMIT_PER_HOST });
  console.log(`[discover] ${discovered.length} distinct candidate slugs`);

  const [blockList, seen] = await Promise.all([loadBlockList(supabase), existingSlugs(supabase)]);
  const fresh: DiscoveredSlug[] = discovered.filter((d) => !seen.has(`${d.platform}:${d.slug}`));
  console.log(`[discover] ${fresh.length} new (not already in companies)`);

  const counts = { valid: 0, dead: 0, allowed: 0, pending: 0, blocked: 0, inserted: 0 };

  for (const { platform, slug } of fresh) {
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

  const promotion = await promoteAllowedCompanies(supabase);

  console.log(
    `[discover] done — valid ${counts.valid}, dead ${counts.dead}; ` +
      `allowed ${counts.allowed}, pending ${counts.pending}, blocked ${counts.blocked}; ` +
      `inserted ${counts.inserted}; promoted ${promotion.promoted} to global sources`,
  );
}

main().catch((err) => {
  console.error('[discover] failed:', err);
  process.exitCode = 1;
});
