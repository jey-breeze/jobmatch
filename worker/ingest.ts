/**
 * `npm run ingest` — the worker ingest cycle (WORKER-SPEC §6, INGESTION-BUILD-SPEC §6).
 *
 * Fetches every active global (system-owned) job source through the existing
 * adapters, fills the shared `jobs` table, then reconciles staleness. Scoring is
 * deliberately NOT here — new jobs land unscored and the webapp scores them
 * per-user (CLAUDE.md: matching is the webapp's job).
 *
 * Runs in GitHub Actions on a daily cron.
 */

import { runIngestionForGlobalSources, reconcileOpenJobs } from '@/lib/ingestion/runner';
import { getWorkerClient } from './env';

async function main(): Promise<void> {
  const supabase = getWorkerClient();

  console.log('[ingest] fetching global sources…');
  const results = await runIngestionForGlobalSources(supabase);

  const fetched = results.reduce((n, r) => n + r.fetched, 0);
  const inserted = results.reduce((n, r) => n + r.inserted, 0);
  const errored = results.filter((r) => r.error);

  for (const r of errored) console.error(`[ingest] ${r.name}: ${r.error}`);

  const closed = await reconcileOpenJobs(supabase);

  console.log(
    `[ingest] done — ${results.length} sources, fetched ${fetched}, inserted ${inserted} new, ` +
      `${errored.length} errored; closed ${closed} stale jobs`,
  );
}

main().catch((err) => {
  console.error('[ingest] failed:', err);
  process.exitCode = 1;
});
