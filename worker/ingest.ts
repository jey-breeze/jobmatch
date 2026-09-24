/**
 * `npm run ingest` — the worker ingest cycle (WORKER-SPEC §6, INGESTION-BUILD-SPEC §6).
 *
 * First drains the employer boards extension captures queued (extension plan
 * Step 1.7) through discovery's validate / gate / promote path, so a board
 * promoted this morning is ingested in the same run. Then fetches every active
 * global (system-owned) job source through the existing adapters, fills the
 * shared `jobs` table, and reconciles staleness. Scoring is
 * deliberately NOT here — new jobs land unscored and the webapp scores them
 * per-user (CLAUDE.md: matching is the webapp's job).
 *
 * Runs in GitHub Actions on a daily cron, inside a time budget: boards go
 * oldest-fetched first and none starts after INGEST_BUDGET_MIN, so the run
 * ends before the workflow's timeout and the next run continues where this one
 * stopped (docs/INGEST-PLAN.md, PR 0).
 */

import { runIngestionForGlobalSources, reconcileOpenJobs } from '@/lib/ingestion/runner';
import { getWorkerClient } from './env';
import { PoliteFetcher } from './fetch';
import { drainBoardQueue } from './registry/board-queue';
import { loadBlockList } from './registry/candidates';
import { promoteAllowedCompanies } from './registry/promote';

/** Boards validated per run; each is one throttled ATS request. */
const MAX_QUEUED_BOARDS = Number(process.env.INGEST_MAX_QUEUED_BOARDS ?? 50);

/**
 * Minutes after start when no new board begins. The workflow's timeout is 25
 * and setup (checkout, npm ci) takes about a minute before this process
 * starts, so 21 leaves room for the board in flight and for reconcile.
 */
const BUDGET_MIN = Number(process.env.INGEST_BUDGET_MIN ?? 21);
/** Reconcile stops starting batches this long after the board budget. */
const RECONCILE_GRACE_MIN = 1.5;

/**
 * Boards captured with the extension. Non-fatal like reconcile: a failure here
 * must not cost the day's ingest, and the queue simply waits for tomorrow.
 */
async function drainCapturedBoards(supabase: ReturnType<typeof getWorkerClient>): Promise<void> {
  try {
    const blockList = await loadBlockList(supabase);
    const drain = await drainBoardQueue(supabase, new PoliteFetcher(), blockList, MAX_QUEUED_BOARDS);
    if (drain.read === 0) {
      console.log('[ingest] no captured boards queued');
      return;
    }
    const promotion = await promoteAllowedCompanies(supabase, drain.candidates);
    const c = drain.counts;
    console.log(
      `[ingest] captured boards: ${drain.read} queued, ${drain.known} already known; ` +
        (c
          ? `valid ${c.valid}, dead ${c.dead}, transient ${c.transient} (kept for next run); ` +
            `allowed ${c.allowed}, pending ${c.pending}, blocked ${c.blocked}; `
          : '') +
        `promoted ${promotion.ownPromoted} to global sources`,
    );
  } catch (err) {
    console.error(`[ingest] captured-board queue failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function main(): Promise<void> {
  const started = Date.now();
  const deadline = started + BUDGET_MIN * 60_000;
  const supabase = getWorkerClient();

  await drainCapturedBoards(supabase);

  console.log(`[ingest] fetching global sources, oldest first, until ${new Date(deadline).toISOString()}…`);
  const { results, notReached } = await runIngestionForGlobalSources(supabase, { deadline });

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
    closed = await reconcileOpenJobs(supabase, undefined, { deadline: deadline + RECONCILE_GRACE_MIN * 60_000 });
  } catch (err) {
    reconcileError = err instanceof Error ? err.message : String(err);
    console.error(`[ingest] reconcile failed (non-fatal): ${reconcileError}`);
  }

  console.log(
    `[ingest] done in ${((Date.now() - started) / 60_000).toFixed(1)} min: ${results.length} sources, ` +
      `${notReached} left for the next run, fetched ${fetched}, inserted ${inserted} new, ` +
      `${errored.length} errored; ` +
      (reconcileError ? 'reconcile skipped this run' : `closed ${closed} stale jobs`),
  );
}

main().catch((err) => {
  console.error('[ingest] failed:', err);
  process.exitCode = 1;
});
