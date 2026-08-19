/**
 * `npm run seed-list` — resolve a curated company list (hand-picked, not from
 * Common Crawl) against Greenhouse/Lever/Ashby and seed them into `companies`
 * / global `job_sources`, reusing the exact validate/classify/insert/promote
 * path discovery uses (worker/registry/candidates.ts + promote.ts). No
 * parallel pipeline.
 *
 * Input: a CSV with columns name,domain,country,industry — domain is
 * optional but sharpens the slug guess a lot when present (see
 * ./registry/company-list.ts). Generate one candidate slug from the domain
 * and one from the company name, then probe both across all three platforms
 * — there's no way to know which ATS (if any) a company uses without asking.
 *
 * SCALE WARNING: each company can cost up to 6 requests (2 slug guesses x 3
 * platforms), all through the shared PoliteFetcher (6-8s/request, one host
 * at a time). A list of ~1000 companies is multiple hours end to end — this
 * is NOT meant to finish in one sitting. Set SEED_LIMIT to bound how many
 * *companies* (not requests) a single run processes; already-tried slugs
 * (resolved OR unreachable) are skipped on every subsequent run via
 * existingSlugs(), so re-running with the same CSV always makes forward
 * progress from where the last run stopped — same resumability discover.ts
 * relies on for Common Crawl.
 *
 * At the end of a run, companies from this batch that could not be placed on
 * ANY of the three platforms (every candidate slug came back confirmed
 * `not_found`, or was already known `unreachable` from a prior run) are
 * written to worker/registry/data/unresolved-companies.csv for manual
 * investigation. A company with any candidate that only hit a
 * `transient_error` this run is deliberately left out of that CSV — that's
 * an inconclusive result, not a confirmed miss, and it gets another chance
 * on a future run instead of being reported as a false "couldn't find it".
 *
 * Run locally (`npx tsx worker/seed-list.ts <path.csv>`) or as a manually
 * dispatched GitHub Actions job — NOT suited to the 30-minute scheduled
 * discover.yml window at full list size.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { getWorkerClient } from './env';
import { PoliteFetcher } from './fetch';
import { loadBlockList, existingSlugs, processCandidates } from './registry/candidates';
import { promoteAllowedCompanies } from './registry/promote';
import { candidateSlugsFor, parseCuratedCsv, type CuratedCompany } from './registry/company-list';
import type { DiscoveredSlug, DiscoverablePlatform } from './registry/discover';
import type { ValidationOutcome } from './registry/resolve';
import type { Database } from '@/lib/db';

const PLATFORMS: DiscoverablePlatform[] = ['greenhouse', 'lever', 'ashby'];
const CSV_PATH = process.argv[2] ?? 'worker/registry/data/curated-companies.csv';
const SEED_LIMIT = process.env.SEED_LIMIT ? Number(process.env.SEED_LIMIT) : undefined;
const UNRESOLVED_CSV_PATH = 'worker/registry/data/unresolved-companies.csv';

function csvField(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Serialize confirmed-miss companies back to the same name,domain,country,industry
 * shape the input CSV uses (see CuratedCompany / parseCuratedCsv in ./registry/company-list.ts). */
function toUnresolvedCsv(companies: CuratedCompany[]): string {
  const header = 'name,domain,country,industry';
  const rows = companies.map((c) =>
    [c.name, c.domain ?? '', c.country, c.industry].map(csvField).join(','),
  );
  return [header, ...rows].join('\n') + '\n';
}

async function main(): Promise<void> {
  const supabase = getWorkerClient();
  const fetcher = new PoliteFetcher();

  const csvText = readFileSync(CSV_PATH, 'utf8');
  const companies = parseCuratedCsv(csvText);
  console.log(`[seed-list] ${companies.length} companies in ${CSV_PATH}`);

  const [blockList, seen] = await Promise.all([loadBlockList(supabase), existingSlugs(supabase)]);

  // A company is "done" once every one of its candidate (platform, slug)
  // pairs has already been tried (resolved or unreachable) in a prior run.
  function isUntried(company: CuratedCompany): boolean {
    const slugs = candidateSlugsFor(company);
    return slugs.some((slug) => PLATFORMS.some((p) => !seen.has(`${p}:${slug}`)));
  }

  const remaining = companies.filter(isUntried);
  console.log(`[seed-list] ${remaining.length} companies not yet fully tried`);

  const batch = SEED_LIMIT ? remaining.slice(0, SEED_LIMIT) : remaining;
  if (SEED_LIMIT) {
    console.log(`[seed-list] processing ${batch.length} of ${remaining.length} (SEED_LIMIT=${SEED_LIMIT})`);
  }

  const candidateSeen = new Set<string>();
  const candidates: DiscoveredSlug[] = [];
  for (const company of batch) {
    for (const slug of candidateSlugsFor(company)) {
      for (const platform of PLATFORMS) {
        const key = `${platform}:${slug}`;
        if (seen.has(key) || candidateSeen.has(key)) continue;
        candidateSeen.add(key);
        candidates.push({ platform, slug });
      }
    }
  }
  console.log(`[seed-list] ${candidates.length} (platform, slug) probes to run`);

  const counts = await processCandidates(supabase, fetcher, blockList, candidates, 'seed_list');
  const promotion = await promoteAllowedCompanies(supabase, candidates);

  // --- Build the unresolved-companies CSV (confirmed misses only) ---
  //
  // `counts.results` covers every candidate key actually probed this run
  // (including transient_error ones — only the DB insert is skipped for
  // those, per processCandidates). A candidate key can be absent from
  // `counts.results` only because it was already in `seen` from a prior
  // run — for those we look up the prior resolution_status directly.
  const resultsMap = new Map<string, ValidationOutcome>();
  for (const r of counts.results) {
    resultsMap.set(`${r.platform}:${r.slug}`, r.outcome);
  }

  // Recompute each batch company's full candidate-key list (mirrors the loop
  // above that built `candidates`), and collect the slugs whose outcome
  // isn't in `resultsMap` this run — those need a DB lookup for their prior
  // resolution_status.
  const companyKeys = new Map<CuratedCompany, string[]>();
  const slugsNeedingLookup = new Set<string>();
  for (const company of batch) {
    const keys: string[] = [];
    for (const slug of candidateSlugsFor(company)) {
      for (const platform of PLATFORMS) {
        const key = `${platform}:${slug}`;
        keys.push(key);
        if (!resultsMap.has(key)) slugsNeedingLookup.add(slug);
      }
    }
    companyKeys.set(company, keys);
  }

  const priorStatusByKey = new Map<string, Database['public']['Enums']['company_resolution_status']>();
  if (slugsNeedingLookup.size > 0) {
    const { data: priorRows, error: priorError } = await supabase
      .from('companies')
      .select('ats_platform, ats_slug, resolution_status')
      .in('ats_slug', Array.from(slugsNeedingLookup));
    if (priorError) throw new Error(`unresolved-companies lookup failed: ${priorError.message}`);
    for (const row of priorRows ?? []) {
      if (row.ats_platform === null || row.ats_slug === null) continue;
      priorStatusByKey.set(`${row.ats_platform}:${row.ats_slug}`, row.resolution_status);
    }
  }

  type KeyStatus = 'found' | 'confirmed_miss' | 'transient' | 'unknown';
  function statusOf(key: string): KeyStatus {
    const outcome = resultsMap.get(key);
    if (outcome === 'valid') return 'found';
    if (outcome === 'not_found') return 'confirmed_miss';
    if (outcome === 'transient_error') return 'transient';
    const prior = priorStatusByKey.get(key);
    if (prior === 'resolved') return 'found';
    if (prior === 'unreachable') return 'confirmed_miss';
    // Shouldn't occur under normal invariants (every candidate key is either
    // freshly probed or already known in the DB) — treated conservatively:
    // not a confirmed miss, so the company is excluded from the CSV rather
    // than reported as a false "couldn't find it".
    return 'unknown';
  }

  const unresolved: CuratedCompany[] = [];
  for (const company of batch) {
    const statuses = (companyKeys.get(company) ?? []).map(statusOf);
    const foundOrTransient = statuses.some((s) => s === 'found' || s === 'transient');
    const allConfirmedMiss = statuses.every((s) => s === 'confirmed_miss');
    if (!foundOrTransient && allConfirmedMiss) unresolved.push(company);
  }

  writeFileSync(UNRESOLVED_CSV_PATH, toUnresolvedCsv(unresolved), 'utf8');
  console.log(
    `[seed-list] ${unresolved.length} companies in this batch could not be placed on any platform` +
      ` — see unresolved-companies.csv`,
  );

  const stillRemaining = remaining.length - batch.length;
  console.log(
    `[seed-list] done — valid ${counts.valid}, dead ${counts.dead}, transient ${counts.transient}; ` +
      `allowed ${counts.allowed}, pending ${counts.pending}, blocked ${counts.blocked}; ` +
      `inserted ${counts.inserted}; promoted ${promotion.promoted} to global sources ` +
      `(${promotion.ownPromoted} from this run, ${promotion.backlogPromoted} backlog from other runs). ` +
      `${stillRemaining} companies left for a future run.`,
  );
}

main().catch((err) => {
  console.error('[seed-list] failed:', err);
  process.exitCode = 1;
});
