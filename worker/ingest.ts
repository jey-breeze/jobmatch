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
 * Runs in GitHub Actions twice a day, inside a time budget: boards go
 * oldest-fetched first and none starts after INGEST_BUDGET_MIN, so the run
 * ends before the workflow's timeout and the next run continues where this one
 * stopped (docs/INGEST-PLAN.md, PR 0). Each platform's boards are fetched
 * several at once at a fixed rate, with a few database write lanes shared
 * between them (PR 4).
 */

import { percentile } from '@/lib/ingestion/pool';
import {
  coverageHealth,
  parseCloseMode,
  parsePlatformRates,
  reconcileOpenJobs,
  reconcileUnownedJobs,
  runIngestionForGlobalSources,
  UNVERIFIED_HOURS,
} from '@/lib/ingestion/runner';
import { dreamSourceIds } from '@/lib/ingestion/dream';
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
 * How jobs close (docs/INGEST-PLAN.md, PR 2). `shadow` (the default) closes as
 * before, on the 5-day rule, and only reports what closing by board would do;
 * `on` closes a job when its own board no longer lists it and keeps the
 * 5-day rule for jobs no board can vouch for. Set by the INGEST_CLOSE_MODE
 * repository variable in GitHub.
 */
const CLOSE_MODE = parseCloseMode(process.env.INGEST_CLOSE_MODE);

/**
 * Requests a second per platform, over DEFAULT_PLATFORM_RATES, e.g.
 * `greenhouse=4,ashby=3,lever=1`. Set by the INGEST_RATES repository variable,
 * so the rates rise without a deploy once a week passes with no 429s.
 */
const RATES = parsePlatformRates(process.env.INGEST_RATES);

/**
 * Boards writing to the database at once. Set by the INGEST_WRITE_LANES
 * repository variable; lower it if the write-lane line shows timeouts climbing.
 */
const WRITE_LANES = Math.max(1, Number(process.env.INGEST_WRITE_LANES || 3) || 3);

/**
 * The run goes red (exit 1) when more than this share of healthy boards had
 * no successful fetch in UNVERIFIED_HOURS: the ingest is falling behind, so
 * GitHub's failure email means something (docs/INGEST-PLAN.md, PR 3).
 */
const ALARM_PCT = Number(process.env.INGEST_ALARM_PCT ?? 5);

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

  for (const part of RATES.ignored) console.error(`[ingest] INGEST_RATES: ignored "${part}"`);
  const rateList = Object.entries(RATES.rates)
    .map(([type, r]) => `${type} ${r.perSecond}/s x${r.workers}`)
    .join(', ');
  console.log(
    `[ingest] fetching global sources, oldest first, until ${new Date(deadline).toISOString()}; ` +
      `closing: ${CLOSE_MODE}; rates: ${rateList}; ${WRITE_LANES} write lanes…`,
  );
  // People's dream companies go first, so their boards are fetched every run
  // (docs/DREAM-COMPANIES-PLAN.md). If the list can't be read, the run goes on
  // in plain oldest-first order rather than not running.
  const first = await dreamSourceIds(supabase).catch((err: unknown) => {
    console.error(`[ingest] dream companies not loaded, fetching oldest first only: ${err instanceof Error ? err.message : String(err)}`);
    return new Set<string>();
  });
  console.log(`[ingest] ${first.size} dream company boards go first`);
  const { results, notReached, deferred, platforms, avgLaneWaitMs } = await runIngestionForGlobalSources(supabase, {
    deadline,
    closeMode: CLOSE_MODE,
    platforms: RATES.rates,
    writeLanes: WRITE_LANES,
    first,
  });

  for (const p of platforms ?? []) {
    const own = results.filter((r) => r.type === p.type);
    const ms = (values: Array<number | undefined>, pct: number) => {
      const v = percentile(values.filter((x): x is number => x !== undefined), pct);
      return v === null ? '-' : `${(v / 1000).toFixed(2)}s`;
    };
    const fetchMs = own.map((r) => r.fetchMs);
    const writeMs = own.map((r) => r.writeMs);
    console.log(
      `[ingest] ${p.type}: ${p.boards} boards, ${p.requests} requests, ${p.throttled} rate-limited (429)` +
        (p.throttled ? `, ended at ${p.perSecond.toFixed(2)}/s` : '') +
        (p.tripped ? ', STOPPED after repeated 429s' : '') +
        `; per board: fetch p50 ${ms(fetchMs, 50)} p90 ${ms(fetchMs, 90)} ` +
        `(of which ${(p.avgSlotWaitMs / 1000).toFixed(2)}s average waiting for a rate slot), ` +
        `write p50 ${ms(writeMs, 50)} p90 ${ms(writeMs, 90)}`,
    );
  }
  if (avgLaneWaitMs !== undefined) {
    // High here, with slot waits low, means the database is the bottleneck.
    const retried = results.filter((r) => r.writeRetried).length;
    console.log(
      `[ingest] write lanes: ${WRITE_LANES}, average wait for one ${(avgLaneWaitMs / 1000).toFixed(2)}s; ` +
        `${retried} boards' writes retried after a database timeout`,
    );
  }

  const fetched = results.reduce((n, r) => n + r.fetched, 0);
  const inserted = results.reduce((n, r) => n + r.inserted, 0);
  const errored = results.filter((r) => r.error);

  for (const r of errored) console.error(`[ingest] ${r.name}: ${r.error}`);

  const gone = results.filter((r) => r.gone);
  for (const r of gone) {
    console.log(
      `[ingest] board gone: ${r.name}` +
        (r.close ? ` (${r.close.mode === 'on' ? `closed ${r.close.closed}` : `would close ${r.close.wouldClose}`} open jobs)` : ''),
    );
  }

  const closes = results.flatMap((r) => (r.close && !r.gone ? [{ name: r.name, ...r.close }] : []));
  const byBoard = {
    boards: closes.length,
    wouldClose: closes.reduce((n, c) => n + c.wouldClose, 0),
    closed: closes.reduce((n, c) => n + c.closed, 0),
    held: closes.filter((c) => c.held),
    failed: closes.filter((c) => c.error),
  };
  for (const c of byBoard.held) console.log(`[ingest] held a close on ${c.name}: ${c.wouldClose} of ${c.openOwned} open jobs`);
  for (const c of byBoard.failed) console.error(`[ingest] closing failed on ${c.name}: ${c.error}`);

  // Reconcile is idempotent and runs daily, so one skipped pass is harmless —
  // but a failure here used to exit non-zero and paint a 26-minute successful
  // ingest as a red X, which just trains us to ignore the signal. Report it
  // and keep the run green; the next cron reconciles what this one missed.
  // In shadow mode the old rule still closes everything stale; switched on,
  // only jobs no board can vouch for close on time.
  let closed = 0;
  let reconcileError: string | null = null;
  try {
    const reconcileOpts = { deadline: deadline + RECONCILE_GRACE_MIN * 60_000 };
    closed =
      CLOSE_MODE === 'on'
        ? await reconcileUnownedJobs(supabase, undefined, reconcileOpts)
        : await reconcileOpenJobs(supabase, undefined, reconcileOpts);
  } catch (err) {
    reconcileError = err instanceof Error ? err.message : String(err);
    console.error(`[ingest] reconcile failed (non-fatal): ${reconcileError}`);
  }

  console.log(
    `[ingest] done in ${((Date.now() - started) / 60_000).toFixed(1)} min: ${results.length} sources, ` +
      `${notReached} left for the next run, ${deferred} backing off, ${gone.length} gone, ` +
      `fetched ${fetched}, inserted ${inserted} new, ` +
      `${errored.length} errored; ` +
      (CLOSE_MODE === 'shadow'
        ? `by board (shadow) would close ${byBoard.wouldClose} across ${byBoard.boards} boards, `
        : CLOSE_MODE === 'on'
          ? `closed ${byBoard.closed} no longer listed across ${byBoard.boards} boards, `
          : '') +
      (byBoard.held.length ? `${byBoard.held.length} boards held, ` : '') +
      (byBoard.failed.length ? `${byBoard.failed.length} closes failed, ` : '') +
      (reconcileError
        ? 'reconcile skipped this run'
        : `closed ${closed} stale ${CLOSE_MODE === 'on' ? 'unowned ' : ''}jobs`),
  );

  // Coverage: are we reaching every healthy board? A check that fails is
  // reported, not fatal; the next run checks again.
  try {
    const health = await coverageHealth(supabase);
    const pct = health.active ? (health.unverified / health.active) * 100 : 0;
    const line =
      `[ingest] coverage: ${health.unverified} of ${health.active} healthy boards (${pct.toFixed(1)}%) had no ` +
      `successful fetch in ${UNVERIFIED_HOURS} h; ${health.failing} failing`;
    if (pct > ALARM_PCT) {
      console.error(`${line}. Over ${ALARM_PCT}%: the ingest is falling behind.`);
      process.exitCode = 1;
    } else {
      console.log(line);
    }
  } catch (err) {
    console.error(`[ingest] coverage check failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`);
  }
}

main().catch((err) => {
  console.error('[ingest] failed:', err);
  process.exitCode = 1;
});
