/**
 * `npm run copy-to-staging` — fill the staging database with public listings
 * from live, so the staging site has real jobs to match against.
 *
 * Copies only global, public data, in foreign-key order:
 *   1. job_sources with no owner (the boards ingestion reads)
 *   2. companies
 *   3. the most recently seen open jobs, excluding extension captures
 *
 * Never copies anything a user owns: no profiles, decisions, matches,
 * resumes, user-added sources or captured jobs. Staging accounts sign up fresh.
 *
 * Every write is an upsert on id, so re-running refreshes what's there. It
 * refuses to start unless the staging settings are present and point at a
 * different project from live (worker/staging.ts).
 *
 * Usage:
 *   npm run copy-to-staging                # 5,000 open jobs
 *   npm run copy-to-staging -- --jobs 500
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { loadLocalEnv } from './env';
import { chunk, copyTargets, parseJobCount, type DbTarget } from './staging';

type Db = SupabaseClient<Database>;

const DEFAULT_JOBS = 5000;
/** PostgREST returns at most 1,000 rows a request. */
const PAGE = 1000;
/** Jobs carry full descriptions (~5KB each), so they move in smaller batches. */
const JOB_BATCH = 200;
const ZERO_UUID = '00000000-0000-0000-0000-000000000000';

function client(t: DbTarget): Db {
  return createClient<Database>(t.url, t.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** A copy of `row` without `keys`, for columns the database sets itself. */
function omit<T extends object, K extends keyof T>(row: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...row };
  for (const k of keys) delete copy[k];
  return copy;
}

async function copySources(live: Db, staging: Db): Promise<Set<string>> {
  const copied = new Set<string>();
  let after = ZERO_UUID;
  for (;;) {
    const { data, error } = await live
      .from('job_sources')
      .select('*')
      .is('user_id', null)
      .gt('id', after)
      .order('id')
      .limit(PAGE);
    if (error) throw new Error(`Reading job_sources: ${error.message}`);
    if (!data.length) break;
    // created_at and updated_at are set by the database (and a trigger).
    const rows = data.map((s) => omit(s, 'created_at', 'updated_at'));
    const { error: writeError } = await staging.from('job_sources').upsert(rows, { onConflict: 'id' });
    if (writeError) throw new Error(`Writing job_sources: ${writeError.message}`);
    for (const row of data) copied.add(row.id);
    after = data[data.length - 1].id;
  }
  return copied;
}

async function copyCompanies(live: Db, staging: Db, sources: Set<string>): Promise<number> {
  let count = 0;
  let after = ZERO_UUID;
  for (;;) {
    const { data, error } = await live.from('companies').select('*').gt('id', after).order('id').limit(PAGE);
    if (error) throw new Error(`Reading companies: ${error.message}`);
    if (!data.length) break;
    // A company can point at a source that wasn't copied (a user's own). Drop
    // the link rather than the company.
    const rows = data.map((row) => {
      const c = omit(row, 'created_at');
      return c.job_source_id && !sources.has(c.job_source_id) ? { ...c, job_source_id: null } : c;
    });
    const { error: writeError } = await staging.from('companies').upsert(rows, { onConflict: 'id' });
    if (writeError) throw new Error(`Writing companies: ${writeError.message}`);
    count += rows.length;
    after = data[data.length - 1].id;
  }
  return count;
}

/** Ids of the newest open, non-extension jobs, newest first. */
async function recentJobIds(live: Db, want: number): Promise<string[]> {
  const ids: string[] = [];
  while (ids.length < want) {
    const from = ids.length;
    const to = Math.min(from + PAGE, want) - 1;
    const { data, error } = await live
      .from('jobs')
      .select('id')
      .eq('is_open', true)
      .neq('source_type', 'extension')
      .order('first_seen_at', { ascending: false })
      .order('id')
      .range(from, to);
    if (error) throw new Error(`Listing jobs: ${error.message}`);
    if (!data.length) break;
    ids.push(...data.map((r) => r.id));
  }
  return ids;
}

async function copyJobs(live: Db, staging: Db, ids: string[]): Promise<number> {
  let count = 0;
  for (const batch of chunk(ids, JOB_BATCH)) {
    const { data, error } = await live.from('jobs').select('*').in('id', batch);
    if (error) throw new Error(`Reading jobs: ${error.message}`);
    const { error: writeError } = await staging.from('jobs').upsert(data, { onConflict: 'id' });
    if (writeError) throw new Error(`Writing jobs: ${writeError.message}`);
    count += data.length;
    console.log(`[copy-to-staging] jobs ${count}/${ids.length}`);
  }
  return count;
}

async function main(): Promise<void> {
  loadLocalEnv();
  const { source, target } = copyTargets(process.env);
  const want = parseJobCount(process.argv.slice(2), DEFAULT_JOBS);
  const live = client(source);
  const staging = client(target);

  console.log(`[copy-to-staging] ${new URL(source.url).host} -> ${new URL(target.url).host}`);
  const sources = await copySources(live, staging);
  console.log(`[copy-to-staging] job_sources ${sources.size}`);
  const companies = await copyCompanies(live, staging, sources);
  console.log(`[copy-to-staging] companies ${companies}`);
  const ids = await recentJobIds(live, want);
  const jobs = await copyJobs(live, staging, ids);
  console.log(`[copy-to-staging] done: ${sources.size} sources, ${companies} companies, ${jobs} jobs`);
}

main().catch((err) => {
  console.error('[copy-to-staging] failed:', err);
  process.exitCode = 1;
});
