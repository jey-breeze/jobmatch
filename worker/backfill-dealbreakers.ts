/**
 * `npm run backfill-dealbreakers` — populate `jobs.dealbreaker_flags`.
 *
 * The onboarding Refine screen counts how many matches each deal-breaker would
 * rule out. That question is table-wide, so it has to be answered in SQL, which
 * means the flags must already be on the row. This computes them with
 * `dealbreakerFlags()` — the same DEALBREAKER_PATTERNS the scorer uses — so the
 * stored flags and the live scoring can never disagree.
 *
 * Run once after the migration, then again only if the patterns change.
 * Ingestion sets the flags for new rows.
 *
 * Safety:
 *   - Dry run by default; `--apply` writes. `--limit N` caps a trial.
 *   - Idempotent: recomputes from source text and overwrites, so re-running
 *     converges rather than accumulating.
 *   - Keyset pagination by `id`. Unlike the salary backfill the filter here
 *     doesn't change under us (we visit every row), but keyset paging is still
 *     correct and avoids deep-offset cost on 100k+ rows.
 *
 * Usage:
 *   npm run backfill-dealbreakers                # dry run, reports distribution
 *   npm run backfill-dealbreakers -- --apply     # write
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { Dealbreaker } from '@/lib/types';
import { getWorkerClient } from './env';
import { dealbreakerFlags } from '@/lib/matching/features';

const PAGE_SIZE = 500;
const WRITE_CONCURRENCY = 8;

interface Args {
  apply: boolean;
  limit: number | null;
}

function parseArgs(argv: string[]): Args {
  const i = argv.indexOf('--limit');
  const raw = i === -1 ? null : Number.parseInt(argv[i + 1] ?? '', 10);
  return {
    apply: argv.includes('--apply'),
    limit: raw !== null && Number.isFinite(raw) && raw > 0 ? raw : null,
  };
}

async function pooled<T>(items: T[], size: number, task: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (cursor < items.length) await task(items[cursor++]);
  });
  await Promise.all(workers);
}

/** Same-membership check — order from `dealbreakerFlags` is stable, but be safe. */
function sameFlags(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((v) => set.has(v));
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const supabase: SupabaseClient<Database> = getWorkerClient();

  console.log(
    `[backfill-dealbreakers] ${args.apply ? 'APPLY — writing changes' : 'DRY RUN — no writes'}` +
      `${args.limit ? `, limit ${args.limit} rows` : ''}`,
  );

  let after = '00000000-0000-0000-0000-000000000000';
  let scanned = 0;
  let changed = 0;
  let written = 0;
  let failed = 0;
  const distribution = new Map<Dealbreaker, number>();

  for (;;) {
    const { data, error } = await supabase
      .from('jobs')
      .select('id, title, description, location, remote_mode, dealbreaker_flags')
      .gt('id', after)
      .order('id', { ascending: true })
      .limit(PAGE_SIZE);

    if (error) throw new Error(`Failed to read jobs: ${error.message}`);
    if (!data || data.length === 0) break;

    after = data[data.length - 1].id;
    scanned += data.length;

    const updates: { id: string; flags: Dealbreaker[] }[] = [];
    for (const job of data) {
      const flags = dealbreakerFlags(job);
      for (const f of flags) distribution.set(f, (distribution.get(f) ?? 0) + 1);
      if (!sameFlags(job.dealbreaker_flags ?? [], flags)) {
        updates.push({ id: job.id, flags });
      }
    }
    changed += updates.length;

    if (args.apply && updates.length > 0) {
      await pooled(updates, WRITE_CONCURRENCY, async (u) => {
        const { error: writeError } = await supabase
          .from('jobs')
          .update({ dealbreaker_flags: u.flags })
          .eq('id', u.id);
        if (writeError) {
          failed++;
          if (failed <= 5) {
            console.error(`[backfill-dealbreakers] ${u.id} failed: ${writeError.message}`);
          }
        } else {
          written++;
        }
      });
    }

    if (scanned % 5000 < PAGE_SIZE) {
      console.log(
        `[backfill-dealbreakers] scanned ${scanned}, needing update ${changed}` +
          (args.apply ? `, written ${written}${failed ? `, failed ${failed}` : ''}` : ''),
      );
    }

    if (data.length < PAGE_SIZE) break;
    if (args.limit !== null && scanned >= args.limit) break;
  }

  console.log(`\n[backfill-dealbreakers] flag distribution across ${scanned} rows:`);
  const rows = [...distribution.entries()].sort((a, b) => b[1] - a[1]);
  if (rows.length === 0) {
    console.log('  (none matched)');
  } else {
    for (const [flag, count] of rows) {
      console.log(
        `  ${flag.padEnd(20)} ${String(count).padStart(6)}  ${((100 * count) / scanned).toFixed(1)}%`,
      );
    }
  }

  console.log(
    `\n[backfill-dealbreakers] done — scanned ${scanned}, ${changed} needed updating` +
      (args.apply
        ? `; wrote ${written}${failed ? `, ${failed} failed` : ''}.`
        : `. Re-run with --apply to write them.`),
  );
}

main().catch((err) => {
  console.error('[backfill-dealbreakers] failed:', err);
  process.exitCode = 1;
});
