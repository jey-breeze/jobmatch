/**
 * `npm run import-resolved <path.csv>` — import a company list whose ATS
 * platform and slug are ALREADY resolved.
 *
 * Not the same job as `seed-list`. That one takes name/domain/country/industry
 * and spends up to 6 probes per company discovering which board (if any) a
 * company is on. This one takes the answer and records it. Running a resolved
 * list through seed-list instead loses two things badly:
 *
 *   - the slug, wherever the name guesser can't reproduce it. `Abby Care`
 *     guesses `abbycare`; the real board is `abby-care`. On the list this was
 *     written for, 94 of 702 slugs were unreachable that way.
 *   - every company the database has already written off. seed-list skips any
 *     (platform, slug) it has tried before, `unreachable` included — so a
 *     company a prior run failed to reach can never be revived by it, which
 *     is exactly the case a hand-resolved list exists to fix.
 *
 * What it does instead, per company:
 *
 *   - not in `companies`  -> insert as resolved, through the agency gate
 *   - present, unreachable -> re-probe the board for real, and promote it to
 *     resolved only if the probe agrees. The database and the file disagree
 *     about these; a probe settles it. Overwriting a "no" with a "yes" on the
 *     file's word alone would launder a claim into a fact.
 *   - present, resolved   -> nothing. Re-running is a no-op.
 *
 * Promotion to global `job_sources` reuses promoteAllowedCompanies() exactly
 * as discovery does — no parallel path. Because it names the source from
 * `companies.name`, importing the display name rather than the slug is what
 * makes a source read "Abby Care (ashby)" instead of "abby-care (ashby)".
 *
 * Flags:
 *   --dry-run      report every intended change and write nothing
 *   --trust-file   skip the re-probe and take `unreachable` rows at their
 *                  word. Fast, and a way to lie to yourself. Off by default.
 *   IMPORT_LIMIT=n bound how many companies a single run processes
 *
 * Re-probing is the slow part: one request per contested company through the
 * shared PoliteFetcher at 6-8s each. 156 contested rows is roughly 20 minutes.
 */

import { readFileSync } from 'node:fs';
import { getWorkerClient } from './env';
import { PoliteFetcher } from './fetch';
import { loadBlockList } from './registry/candidates';
import { promoteAllowedCompanies } from './registry/promote';
import { parseResolvedCsv, type ResolvedCompany } from './registry/resolved-list';
import { validateBoard } from './registry/resolve';
import { classifyCompany } from '@/lib/ingestion/agency-gate';
import type { DiscoveredSlug } from './registry/discover';
import type { Database } from '@/lib/db';
import type { SupabaseClient } from '@supabase/supabase-js';

const POSTGREST_PAGE_SIZE = 1000;

const args = process.argv.slice(2);
const CSV_PATH = args.find((a) => !a.startsWith('--'));
const DRY_RUN = args.includes('--dry-run');
const TRUST_FILE = args.includes('--trust-file');
const IMPORT_LIMIT = process.env.IMPORT_LIMIT ? Number(process.env.IMPORT_LIMIT) : undefined;

interface ExistingRow {
  id: string;
  resolution_status: Database['public']['Enums']['company_resolution_status'];
  review_status: Database['public']['Enums']['company_review_status'];
  job_source_id: string | null;
  name: string;
}

/** Every (platform, slug) already in `companies`, paginated — PostgREST caps
 * a response at 1000 rows and truncates silently rather than erroring. */
async function loadExisting(
  supabase: SupabaseClient<Database>,
): Promise<Map<string, ExistingRow>> {
  const out = new Map<string, ExistingRow>();
  for (let from = 0; ; from += POSTGREST_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('companies')
      .select('id, name, ats_platform, ats_slug, resolution_status, review_status, job_source_id')
      .not('ats_slug', 'is', null)
      .range(from, from + POSTGREST_PAGE_SIZE - 1);
    if (error) throw new Error(`loadExisting: ${error.message}`);
    for (const c of data ?? []) {
      out.set(`${c.ats_platform}:${c.ats_slug}`, {
        id: c.id,
        name: c.name,
        resolution_status: c.resolution_status,
        review_status: c.review_status,
        job_source_id: c.job_source_id,
      });
    }
    if (!data || data.length < POSTGREST_PAGE_SIZE) break;
  }
  return out;
}

async function main(): Promise<void> {
  if (!CSV_PATH) {
    console.error('usage: npm run import-resolved <path.csv> [--dry-run] [--trust-file]');
    process.exitCode = 1;
    return;
  }

  const { companies, rejected } = parseResolvedCsv(readFileSync(CSV_PATH, 'utf8'));
  console.log(`[import] ${companies.length} usable rows in ${CSV_PATH}`);
  if (rejected.length > 0) {
    console.log(`[import] ${rejected.length} rows rejected:`);
    for (const r of rejected.slice(0, 20)) console.log(`  row ${r.row}: ${r.reason}`);
    if (rejected.length > 20) console.log(`  ... and ${rejected.length - 20} more`);
  }
  if (DRY_RUN) console.log('[import] DRY RUN — nothing will be written');

  const supabase = getWorkerClient();
  const [blockList, existing] = await Promise.all([loadBlockList(supabase), loadExisting(supabase)]);

  const toInsert: ResolvedCompany[] = [];
  const contested: ResolvedCompany[] = [];
  let alreadyResolved = 0;

  for (const company of companies) {
    const row = existing.get(`${company.platform}:${company.slug}`);
    if (!row) toInsert.push(company);
    else if (row.resolution_status === 'unreachable') contested.push(company);
    else alreadyResolved++;
  }

  console.log(
    `[import] ${toInsert.length} new, ${contested.length} contested (in the database as ` +
      `unreachable), ${alreadyResolved} already resolved — nothing to do for those`,
  );

  const batch = IMPORT_LIMIT ? toInsert.slice(0, IMPORT_LIMIT) : toInsert;
  if (IMPORT_LIMIT) console.log(`[import] processing ${batch.length} of ${toInsert.length}`);

  // --- New companies -------------------------------------------------
  //
  // A row carrying an open-role count was probed by whoever built the list —
  // that count could only have come from a board that answered. A row with a
  // blank count was inferred instead, usually from a careers page redirecting
  // to the ATS host, which proves the company uses that ATS but not that this
  // slug is its board. So the blank ones get probed and the counted ones are
  // taken as read; re-probing 500 confirmed boards would take hours to
  // re-learn what the file already says.
  //
  // This rule is why the 156 contested rows are treated the way they are:
  // 155 of them had blank counts, and every one that was probed turned out
  // dead. Trusting an unverified row is how a dead board becomes a source
  // that fails silently on every ingest.
  const fetcher = new PoliteFetcher();
  const unverified = batch.filter((c) => c.openRoleCount === null);
  if (unverified.length > 0) {
    console.log(
      `[import] ${unverified.length} of ${batch.length} new rows carry no open-role count ` +
        `— probing those before insert`,
    );
  }

  let inserted = 0;
  let gated = 0;
  let unverifiedDead = 0;
  let unverifiedInconclusive = 0;
  const gateOverrides: string[] = [];

  for (const company of batch) {
    let openRoleCount = company.openRoleCount;

    if (openRoleCount === null) {
      const validation = await validateBoard(fetcher, company.platform, company.slug);
      if (validation.outcome === 'not_found') {
        // Recorded as unreachable rather than skipped, so it is not re-probed
        // on every future run — the same reasoning as processCandidates().
        unverifiedDead++;
        if (!DRY_RUN) {
          await supabase.from('companies').insert({
            name: company.name,
            name_normalized: company.nameNormalized,
            ats_platform: company.platform,
            ats_slug: company.slug,
            resolution_status: 'unreachable',
            discovered_via: 'seed_list',
            last_checked_at: new Date().toISOString(),
          });
        }
        continue;
      }
      if (validation.outcome === 'transient_error') {
        // Nothing written — an inconclusive probe must leave the slug free
        // for a future run rather than locking it out as unreachable.
        unverifiedInconclusive++;
        continue;
      }
      openRoleCount = validation.openRoleCount;
    }

    const classification = classifyCompany(
      { name: company.name, ats_slug: company.slug, openRoleCount },
      blockList,
    );
    if (classification.status !== 'allowed') {
      gated++;
      gateOverrides.push(`${company.name} -> ${classification.status} (${classification.reasons.join(', ')})`);
    }

    if (DRY_RUN) {
      inserted++;
      continue;
    }

    const { error } = await supabase.from('companies').insert({
      name: company.name,
      name_normalized: company.nameNormalized,
      ats_platform: company.platform,
      ats_slug: company.slug,
      resolution_status: 'resolved',
      review_status: classification.status,
      discovered_via: 'seed_list',
      last_checked_at: new Date().toISOString(),
    });

    if (!error) inserted++;
    else if (error.code === '23505')
      console.log(`[import] ${company.platform}:${company.slug} inserted by a concurrent run`);
    else console.error(`[import] insert failed for ${company.platform}:${company.slug}: ${error.message}`);
  }

  if (unverified.length > 0) {
    console.log(
      `[import] unverified rows: ${unverified.length - unverifiedDead - unverifiedInconclusive} ` +
        `confirmed live, ${unverifiedDead} dead (recorded unreachable), ` +
        `${unverifiedInconclusive} inconclusive (left for a future run)`,
    );
  }

  if (gateOverrides.length > 0) {
    console.log(`[import] the agency gate overrode the file on ${gateOverrides.length}:`);
    for (const line of gateOverrides.slice(0, 20)) console.log(`  ${line}`);
  }

  // --- Contested companies -------------------------------------------
  //
  // The file says these boards are live; the database says a prior run could
  // not reach them. One probe each decides, and a transient failure decides
  // nothing — it is left contested for a future run rather than resolved on
  // an inconclusive result.
  let revived = 0;
  let stillDead = 0;
  let inconclusive = 0;

  const contestedBatch = IMPORT_LIMIT ? contested.slice(0, IMPORT_LIMIT) : contested;
  if (contested.length > 0 && !TRUST_FILE) {
    console.log(
      `[import] re-probing ${contestedBatch.length} contested boards ` +
        `(~${Math.ceil((contestedBatch.length * 7) / 60)} min at the polite rate)`,
    );
  }

  for (const company of contestedBatch) {
    const key = `${company.platform}:${company.slug}`;
    const row = existing.get(key);
    if (!row) continue;

    if (TRUST_FILE) {
      revived++;
      if (!DRY_RUN) {
        await supabase
          .from('companies')
          .update({
            name: company.name,
            name_normalized: company.nameNormalized,
            resolution_status: 'resolved',
            review_status: 'allowed',
            last_checked_at: new Date().toISOString(),
          })
          .eq('id', row.id);
      }
      continue;
    }

    const validation = await validateBoard(fetcher, company.platform, company.slug);

    if (validation.outcome === 'transient_error') {
      inconclusive++;
      continue;
    }
    if (validation.outcome === 'not_found') {
      // The database was right and the list is stale. Left unreachable, and
      // last_checked_at is stamped so the next run knows this was retested.
      stillDead++;
      if (!DRY_RUN) {
        await supabase
          .from('companies')
          .update({ last_checked_at: new Date().toISOString() })
          .eq('id', row.id);
      }
      continue;
    }

    const classification = classifyCompany(
      { name: company.name, ats_slug: company.slug, openRoleCount: validation.openRoleCount },
      blockList,
    );
    revived++;
    if (!DRY_RUN) {
      await supabase
        .from('companies')
        .update({
          name: company.name,
          name_normalized: company.nameNormalized,
          resolution_status: 'resolved',
          review_status: classification.status,
          last_checked_at: new Date().toISOString(),
        })
        .eq('id', row.id);
    }
  }

  if (contestedBatch.length > 0) {
    console.log(
      `[import] contested: ${revived} confirmed live, ${stillDead} confirmed dead ` +
        `(left unreachable), ${inconclusive} inconclusive (left for a future run)`,
    );
  }

  // --- Promote --------------------------------------------------------
  if (DRY_RUN) {
    console.log(
      `[import] DRY RUN complete — would insert ${inserted} (${gated} not allowed by the gate) ` +
        `and revive ${revived}; ${unverifiedDead} unverified rows are dead. Nothing written.`,
    );
    return;
  }

  const own: DiscoveredSlug[] = [...batch, ...contestedBatch].map((c) => ({
    platform: c.platform,
    slug: c.slug,
  }));
  const promotion = await promoteAllowedCompanies(supabase, own);

  console.log(
    `[import] done — inserted ${inserted}, revived ${revived}; promoted ${promotion.promoted} ` +
      `to global sources (${promotion.ownPromoted} from this run, ` +
      `${promotion.backlogPromoted} backlog), ${promotion.skipped} skipped.`,
  );
}

main().catch((err) => {
  console.error('[import] failed:', err);
  process.exitCode = 1;
});
