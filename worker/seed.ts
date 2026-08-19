/**
 * `npm run seed` — curated company seed entry point (INGESTION-BUILD-SPEC §5).
 *
 * Common Crawl can never discover Lever boards (Lever's robots.txt blocks
 * CCBot — see the comment above ATS_HOSTS in worker/registry/discover.ts).
 * This entry point takes a hardcoded list of known-good company slugs
 * (worker/registry/seeds.ts), validates each against its real ATS API, runs
 * it through the same agency gate as discovery, and promotes the allowed
 * ones — reusing processCandidates so there's no parallel path.
 *
 * Manual/occasional run (workflow_dispatch only, no cron).
 */

import { getWorkerClient } from './env';
import { PoliteFetcher } from './fetch';
import { loadBlockList, existingSlugs, processCandidates } from './registry/candidates';
import { promoteAllowedCompanies } from './registry/promote';
import { SEED_COMPANIES } from './registry/seeds';

async function main(): Promise<void> {
  const supabase = getWorkerClient();
  const fetcher = new PoliteFetcher();

  const [blockList, seen] = await Promise.all([loadBlockList(supabase), existingSlugs(supabase)]);
  const fresh = SEED_COMPANIES.filter((c) => !seen.has(`${c.platform}:${c.slug}`));
  const skipped = SEED_COMPANIES.length - fresh.length;
  console.log(
    `[seed] ${SEED_COMPANIES.length} seed companies, ${skipped} already in companies, ${fresh.length} to process`,
  );

  const counts = await processCandidates(supabase, fetcher, blockList, fresh, 'seed');

  const promotion = await promoteAllowedCompanies(supabase, fresh);

  console.log(
    `[seed] done — valid ${counts.valid}, dead ${counts.dead}, transient ${counts.transient}; ` +
      `allowed ${counts.allowed}, pending ${counts.pending}, blocked ${counts.blocked}; ` +
      `inserted ${counts.inserted}; promoted ${promotion.promoted} to global sources ` +
      `(${promotion.ownPromoted} from this run, ${promotion.backlogPromoted} backlog from other runs)`,
  );
}

main().catch((err) => {
  console.error('[seed] failed:', err);
  process.exitCode = 1;
});
