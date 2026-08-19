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

import { getWorkerClient } from './env';
import { PoliteFetcher } from './fetch';
import { discoverSlugs, type DiscoveredSlug } from './registry/discover';
import { loadBlockList, existingSlugs, processCandidates } from './registry/candidates';
import { promoteAllowedCompanies } from './registry/promote';

const MAX_VALIDATIONS = Number(process.env.DISCOVER_MAX_VALIDATIONS ?? 200);

async function main(): Promise<void> {
  const supabase = getWorkerClient();
  const fetcher = new PoliteFetcher();

  console.log('[discover] harvesting slugs from Common Crawl…');
  const discovered = await discoverSlugs(fetcher, {});
  console.log(`[discover] ${discovered.length} distinct candidate slugs`);

  const [blockList, seen] = await Promise.all([loadBlockList(supabase), existingSlugs(supabase)]);
  const fresh: DiscoveredSlug[] = discovered.filter((d) => !seen.has(`${d.platform}:${d.slug}`));
  console.log(`[discover] ${fresh.length} new (not already in companies)`);

  // Validating everything (6-8s each) would blow the Actions timeout, so bound
  // it to a batch per run. Discovery is idempotent (existingSlugs skips
  // already-tried companies), so the remainder is simply carried to the next
  // scheduled/manual run rather than lost.
  const batch = fresh.slice(0, MAX_VALIDATIONS);
  console.log(
    `[discover] validating first ${batch.length} of ${fresh.length} new candidates this run ` +
      `(${Math.max(0, fresh.length - batch.length)} carried to future runs)`,
  );

  const counts = await processCandidates(supabase, fetcher, blockList, batch, 'discover');

  const promotion = await promoteAllowedCompanies(supabase, batch);

  console.log(
    `[discover] done — valid ${counts.valid}, dead ${counts.dead}, transient ${counts.transient}; ` +
      `allowed ${counts.allowed}, pending ${counts.pending}, blocked ${counts.blocked}; ` +
      `inserted ${counts.inserted}; promoted ${promotion.promoted} to global sources ` +
      `(${promotion.ownPromoted} from this run, ${promotion.backlogPromoted} backlog from other runs)`,
  );
}

main().catch((err) => {
  console.error('[discover] failed:', err);
  process.exitCode = 1;
});
