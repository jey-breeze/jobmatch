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

  // Reconcile is idempotent and runs daily, so one skipped pass is harmless —
  // but a failure here used to exit non-zero and paint a 26-minute successful
  // ingest as a red X, which just trains us to ignore the signal. Report it
  // and keep the run green; the next cron reconciles what this one missed.
  let closed = 0;
  let reconcileError: string | null = null;
  try {
    closed = await reconcileOpenJobs(supabase);
  } catch (err) {
    reconcileError = err instanceof Error ? err.message : String(err);
    console.error(`[ingest] reconcile failed (non-fatal): ${reconcileError}`);
  }

  console.log(
    `[ingest] done — ${results.length} sources, fetched ${fetched}, inserted ${inserted} new, ` +
      `${errored.length} errored; ` +
      (reconcileError ? 'reconcile skipped this run' : `closed ${closed} stale jobs`),
  );
}

main().catch((err) => {
  console.error('[ingest] failed:', err);
  process.exitCode = 1;
});
