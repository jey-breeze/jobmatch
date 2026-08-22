/**
 * `npm run backfill-job-facts` — populate the deterministic columns on `jobs`:
 * `dealbreaker_flags` plus education, experience, seniority, sponsorship,
 * travel and employment type.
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
 *   npm run backfill-job-facts                # dry run, reports distribution
 *   npm run backfill-job-facts -- --apply     # write
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { Dealbreaker } from '@/lib/types';
import { getWorkerClient } from './env';
import { dealbreakerFlags } from '@/lib/matching/features';
import { extractJobFacts } from '@/lib/ingestion/job-facts';

type JobUpdate = Database['public']['Tables']['jobs']['Update'];

// Each row carries a full description (~5KB), so a page is a few MB on the
// wire. 500 was enough to hit Postgres' statement timeout deep into the table;
// 250 keeps each read comfortably inside it.
const PAGE_SIZE = 250;
const WRITE_CONCURRENCY = 8;
const READ_ATTEMPTS = 4;

const ZERO_UUID = '00000000-0000-0000-0000-000000000000';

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
 * one: this walks 100k+ wide rows against a hosted database. Retrying with
 * backoff turns it into a pause instead of losing the whole pass.
 */
async function readPage(supabase: SupabaseClient<Database>, after: string) {
  let lastError = '';
  for (let attempt = 1; attempt <= READ_ATTEMPTS; attempt++) {
    const { data, error } = await supabase
      .from('jobs')
      .select('id, title, description, location, remote_mode, dealbreaker_flags, education_level, education_equivalent_ok, years_experience_min, seniority_level, sponsorship, travel_required, employment_type')
      .gt('id', after)
      .order('id', { ascending: true })
      .limit(PAGE_SIZE);

    if (!error) return data ?? [];

    lastError = error.message;
    if (attempt < READ_ATTEMPTS) {
      const wait = 500 * 2 ** (attempt - 1);
      console.warn(
        `[backfill-job-facts] read failed (attempt ${attempt}/${READ_ATTEMPTS}): ` +
          `${error.message} — retrying in ${wait}ms`,
      );
      await sleep(wait);
    }
  }
  throw new Error(
    `Failed to read jobs after ${READ_ATTEMPTS} attempts: ${lastError}. ` +
      `Resume with: npm run backfill-job-facts -- --apply --after ${after}`,
  );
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
    `[backfill-job-facts] ${args.apply ? 'APPLY — writing changes' : 'DRY RUN — no writes'}` +
      `${args.limit ? `, limit ${args.limit} rows` : ''}`,
  );

  let after = args.after;
  if (after !== ZERO_UUID) console.log(`[backfill-job-facts] resuming after id ${after}`);

  let scanned = 0;
  let changed = 0;
  let written = 0;
  let failed = 0;
  const distribution = new Map<Dealbreaker, number>();

  for (;;) {
    const data = await readPage(supabase, after);
    if (data.length === 0) break;

    after = data[data.length - 1].id;
    scanned += data.length;

    const updates: { id: string; row: JobUpdate }[] = [];
    for (const job of data) {
      const flags = dealbreakerFlags(job);
      for (const f of flags) distribution.set(f, (distribution.get(f) ?? 0) + 1);

      const facts = extractJobFacts(job);
      const row: JobUpdate = {
        dealbreaker_flags: flags,
        education_level: facts.educationLevel,
        education_equivalent_ok: facts.educationEquivalentOk,
        years_experience_min: facts.yearsExperienceMin,
        seniority_level: facts.seniorityLevel,
        sponsorship: facts.sponsorship,
        travel_required: facts.travelRequired,
        employment_type: facts.employmentType,
      };

      // Skip rows already carrying these exact values, so a re-run after a
      // pattern change only writes what actually moved.
      //
      // Every field in `row` must appear here. `seniority_level` and
      // `education_equivalent_ok` were written but not compared, so a row
      // differing only in one of them counted as unchanged and was skipped —
      // and the run reported "0 needed updating" while leaving them wrong.
      // That hid ~6,400 stale seniority values behind a clean-looking pass.
      const unchanged =
        sameFlags(job.dealbreaker_flags ?? [], flags) &&
        job.education_level === facts.educationLevel &&
        job.education_equivalent_ok === facts.educationEquivalentOk &&
        job.years_experience_min === facts.yearsExperienceMin &&
        job.seniority_level === facts.seniorityLevel &&
        job.sponsorship === facts.sponsorship &&
        job.travel_required === facts.travelRequired &&
        job.employment_type === facts.employmentType;

      if (!unchanged) updates.push({ id: job.id, row });
    }
    changed += updates.length;

    if (args.apply && updates.length > 0) {
      await pooled(updates, WRITE_CONCURRENCY, async (u) => {
        const { error: writeError } = await supabase
          .from('jobs')
          .update(u.row)
          .eq('id', u.id);
        if (writeError) {
          failed++;
          if (failed <= 5) {
            console.error(`[backfill-job-facts] ${u.id} failed: ${writeError.message}`);
          }
        } else {
          written++;
        }
      });
    }

    if (scanned % 5000 < PAGE_SIZE) {
      // The cursor is logged so an interrupted run can resume with --after
      // instead of re-walking the whole table.
      console.log(
        `[backfill-job-facts] scanned ${scanned}, needing update ${changed}` +
          (args.apply ? `, written ${written}${failed ? `, failed ${failed}` : ''}` : '') +
          ` — cursor ${after}`,
      );
    }

    if (data.length < PAGE_SIZE) break;
    if (args.limit !== null && scanned >= args.limit) break;
  }

  console.log(`\n[backfill-job-facts] flag distribution across ${scanned} rows:`);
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
    `\n[backfill-job-facts] done — scanned ${scanned}, ${changed} needed updating` +
      (args.apply
        ? `; wrote ${written}${failed ? `, ${failed} failed` : ''}.`
        : `. Re-run with --apply to write them.`),
  );
}

main().catch((err) => {
  console.error('[backfill-job-facts] failed:', err);
  process.exitCode = 1;
});
