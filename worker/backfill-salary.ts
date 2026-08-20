/**
 * `npm run backfill-salary` — re-parse salary out of descriptions already in
 * the database.
 *
 * `extractSalaryFromDescription` runs at ingestion time, so a parser fix only
 * benefits jobs ingested after it. This replays the current parser over rows
 * that were ingested under an older one, using the description text already
 * stored — no re-fetching, no network calls to any job board.
 *
 * Safety properties:
 *   - Only ever fills rows where `salary_min IS NULL`. It never overwrites a
 *     salary another path already established, so re-running is harmless.
 *   - Dry run by default. Pass `--apply` to actually write.
 *   - Keyset pagination by `id`, not offset. Offset paging would silently skip
 *     rows here: each write removes a row from the `salary_min is null` filter,
 *     shifting every later page backwards past unvisited rows.
 *
 * Usage:
 *   npm run backfill-salary                 # dry run over everything
 *   npm run backfill-salary -- --limit 500  # dry run, first 500 candidates
 *   npm run backfill-salary -- --apply      # write
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { getWorkerClient } from './env';
import { extractSalaryFromDescription } from '@/lib/ingestion/normalize';

// Each row carries a full description (~5KB), so a page is several MB on the
// wire. 1000 was enough to hit Postgres' statement timeout deep into the table
// — the first run died partway and, with no resume, lost the whole pass.
const PAGE_SIZE = 250;
const READ_ATTEMPTS = 4;

const ZERO_UUID = '00000000-0000-0000-0000-000000000000';
/** Concurrent UPDATEs. Each row gets its own values, so there's no bulk form. */
const WRITE_CONCURRENCY = 8;

interface Args {
  apply: boolean;
  limit: number | null;
  after: string;
}

function parseArgs(argv: string[]): Args {
  const limitFlag = argv.indexOf('--limit');
  const raw = limitFlag === -1 ? null : Number.parseInt(argv[limitFlag + 1] ?? '', 10);
  const afterFlag = argv.indexOf('--after');
  const after = afterFlag === -1 ? ZERO_UUID : (argv[afterFlag + 1] ?? ZERO_UUID);
  return {
    apply: argv.includes('--apply'),
    limit: raw !== null && Number.isFinite(raw) && raw > 0 ? raw : null,
    after,
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One page of rows, retrying on transient read failures.
 *
 * A statement timeout mid-run is the expected failure here, not an exceptional
 * one: this walks 65k+ wide rows against a hosted database. Retrying with
 * backoff turns it into a pause rather than losing the pass, and the cursor is
 * reported so an interrupted run resumes instead of starting over.
 */
async function readPage(supabase: SupabaseClient<Database>, after: string) {
  let lastError = '';
  for (let attempt = 1; attempt <= READ_ATTEMPTS; attempt++) {
    const { data, error } = await supabase
      .from('jobs')
      .select('id, title, company, description, salary_currency')
      .is('salary_min', null)
      .not('description', 'is', null)
      .gt('id', after)
      .order('id', { ascending: true })
      .limit(PAGE_SIZE);

    if (!error) return data ?? [];

    lastError = error.message;
    if (attempt < READ_ATTEMPTS) {
      const wait = 500 * 2 ** (attempt - 1);
      console.warn(
        `[backfill-salary] read failed (attempt ${attempt}/${READ_ATTEMPTS}): ` +
          `${error.message} — retrying in ${wait}ms`,
      );
      await sleep(wait);
    }
  }
  throw new Error(
    `Failed to read jobs after ${READ_ATTEMPTS} attempts: ${lastError}. ` +
      `Resume with: npm run backfill-salary -- --apply --after ${after}`,
  );
}

interface Update {
  id: string;
  min: number;
  max: number | null;
  currency: string | null;
  /** What the posting said, so the UI can show "/hr" rather than our x2080. */
  period: string;
}

/** Runs `task` over `items` with a bounded number in flight at once. */
async function pooled<T>(items: T[], size: number, task: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor++];
      await task(item);
    }
  });
  await Promise.all(workers);
}

async function applyUpdates(
  supabase: SupabaseClient<Database>,
  updates: Update[],
): Promise<{ written: number; failed: number }> {
  let written = 0;
  let failed = 0;

  await pooled(updates, WRITE_CONCURRENCY, async (u) => {
    const { error } = await supabase
      .from('jobs')
      .update({
        salary_min: u.min,
        salary_max: u.max,
        salary_currency: u.currency,
        salary_period: u.period as 'year' | 'month' | 'week' | 'day' | 'hour',
      })
      .eq('id', u.id)
      // Re-assert the precondition at write time: if ingestion filled this row
      // in between the read and now, leave its value alone.
      .is('salary_min', null);

    if (error) {
      failed++;
      if (failed <= 5) console.error(`[backfill-salary] update ${u.id} failed: ${error.message}`);
    } else {
      written++;
    }
  });

  return { written, failed };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const supabase = getWorkerClient();

  console.log(
    `[backfill-salary] ${args.apply ? 'APPLY — writing changes' : 'DRY RUN — no writes'}` +
      `${args.limit ? `, limit ${args.limit} candidates` : ''}`,
  );

  let after = args.after;
  if (after !== ZERO_UUID) console.log(`[backfill-salary] resuming after id ${after}`);

  let scanned = 0;
  let matched = 0;
  let written = 0;
  let failed = 0;
  const samples: string[] = [];

  for (;;) {
    const data = await readPage(supabase, after);
    if (data.length === 0) break;

    after = data[data.length - 1].id;
    scanned += data.length;

    const updates: Update[] = [];
    for (const job of data) {
      const parsed = extractSalaryFromDescription(job.description);
      if (!parsed?.min) continue;

      updates.push({
        id: job.id,
        min: parsed.min,
        max: parsed.max,
        // Don't clobber an existing currency with a guess.
        currency: job.salary_currency ?? parsed.currency,
        period: parsed.period,
      });

      if (samples.length < 10) {
        samples.push(
          `${parsed.min.toLocaleString()}–${(parsed.max ?? parsed.min).toLocaleString()} ` +
            `${parsed.currency ?? ''}${parsed.period === 'hour' ? ' (from hourly)' : ''} · ` +
            `${job.title} @ ${job.company}`,
        );
      }
    }

    matched += updates.length;

    if (args.apply && updates.length > 0) {
      const result = await applyUpdates(supabase, updates);
      written += result.written;
      failed += result.failed;
    }

    if (scanned % 5000 < PAGE_SIZE) {
      // The cursor is logged so an interrupted run can resume with --after
      // instead of re-walking the table.
      console.log(
        `[backfill-salary] scanned ${scanned}, parseable ${matched}` +
          (args.apply ? `, written ${written}${failed ? `, failed ${failed}` : ''}` : '') +
          ` — cursor ${after}`,
      );
    }

    if (data.length < PAGE_SIZE) break;
    if (args.limit !== null && matched >= args.limit) break;
  }

  if (samples.length > 0) {
    console.log(`\n[backfill-salary] sample of what was parsed:`);
    for (const s of samples) console.log(`  • ${s}`);
  }

  console.log(
    `\n[backfill-salary] done — scanned ${scanned} rows with a description and no salary; ` +
      `${matched} parseable` +
      (args.apply
        ? `; wrote ${written}${failed ? `, ${failed} failed` : ''}.`
        : `. Re-run with --apply to write them.`),
  );
}

main().catch((err) => {
  console.error('[backfill-salary] failed:', err);
  process.exitCode = 1;
});
