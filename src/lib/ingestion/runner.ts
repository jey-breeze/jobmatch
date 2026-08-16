import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/db';
import type { IngestedJob } from '@/lib/types';
import { fingerprint } from './normalize';
import { getAdapter } from './registry';

export interface IngestSourceResult {
  sourceId: string;
  name: string;
  fetched: number;
  inserted: number;
  error?: string;
}

const DEFAULT_LIMIT_PER_SOURCE = 50;

type JobSourceRow = Database['public']['Tables']['job_sources']['Row'];

/**
 * Runs ingestion for every active job source belonging to `userId`: fetches
 * via each source's adapter, dedupes within the batch, and upserts into the
 * global `jobs` table (conflicts on fingerprint are ignored — the row that
 * won first-seen stays). One bad source never aborts the others. Scoring is
 * intentionally out of scope here; that's owned by src/lib/matching.
 */
export async function runIngestionForUser(
  supabase: SupabaseClient<Database>,
  userId: string,
  opts?: { limitPerSource?: number },
): Promise<IngestSourceResult[]> {
  const limitPerSource = opts?.limitPerSource ?? DEFAULT_LIMIT_PER_SOURCE;

  const { data: sources, error: sourcesError } = await supabase
    .from('job_sources')
    .select('*')
    .eq('user_id', userId)
    .eq('active', true);

  if (sourcesError) {
    throw new Error(
      `runIngestionForUser: failed to load job_sources for user ${userId}: ${sourcesError.message}`,
    );
  }

  const results: IngestSourceResult[] = [];
  for (const source of sources ?? []) {
    results.push(await runOneSource(supabase, source, limitPerSource));
  }
  return results;
}

/** Narrows the DB's `Json` config column to the string map adapters expect. */
function toConfigRecord(config: Json): Record<string, string> {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(config)) {
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

async function runOneSource(
  supabase: SupabaseClient<Database>,
  source: JobSourceRow,
  limitPerSource: number,
): Promise<IngestSourceResult> {
  const runAt = new Date().toISOString();

  try {
    const adapter = getAdapter(source.type);
    const config = toConfigRecord(source.config);

    const ingested = await adapter.fetchJobs(config, {
      limit: limitPerSource,
      since: source.last_run_at ?? undefined,
      fetch,
    });

    const fetched = ingested.length;
    const inserted = await upsertJobs(supabase, ingested);

    await supabase
      .from('job_sources')
      .update({
        last_run_at: runAt,
        last_run_status: 'ok',
        last_run_message: `Fetched ${fetched}, inserted ${inserted} new.`,
        last_run_job_count: inserted,
      })
      .eq('id', source.id);

    return { sourceId: source.id, name: source.name, fetched, inserted };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);

    await supabase
      .from('job_sources')
      .update({
        last_run_at: runAt,
        last_run_status: 'error',
        last_run_message: message,
        last_run_job_count: 0,
      })
      .eq('id', source.id);

    return { sourceId: source.id, name: source.name, fetched: 0, inserted: 0, error: message };
  }
}

/**
 * Dedupes a single source's batch by fingerprint (a source can return the
 * same role twice — cross-posted categories, pagination overlap, etc.) then
 * upserts into the global `jobs` table, ignoring rows that already exist.
 * Returns the count of genuinely new rows.
 */
async function upsertJobs(
  supabase: SupabaseClient<Database>,
  ingested: IngestedJob[],
): Promise<number> {
  const byFingerprint = new Map<string, IngestedJob>();
  for (const job of ingested) {
    if (!job.title?.trim() || !job.company?.trim() || !job.url?.trim()) continue;
    const fp = fingerprint(job);
    if (!byFingerprint.has(fp)) {
      byFingerprint.set(fp, job);
    }
  }

  if (byFingerprint.size === 0) return 0;

  const rows: Database['public']['Tables']['jobs']['Insert'][] = Array.from(
    byFingerprint.entries(),
  ).map(([fp, job]) => ({
    fingerprint: fp,
    source_type: job.source_type,
    source_name: job.source_name,
    external_id: job.external_id,
    title: job.title,
    company: job.company,
    location: job.location,
    remote_mode: job.remote_mode,
    salary_min: job.salary_min,
    salary_max: job.salary_max,
    salary_currency: job.salary_currency,
    description: job.description,
    url: job.url,
    posted_at: job.posted_at,
    // `jobs.raw` was dropped (INGESTION-BUILD-SPEC §3): nothing read it, and
    // url + external_id already let you re-find a posting. Adapters still set
    // `raw` on the in-memory IngestedJob; it is simply no longer persisted.
  }));

  const { data, error } = await supabase
    .from('jobs')
    .upsert(rows, { onConflict: 'fingerprint', ignoreDuplicates: true })
    .select('id');

  if (error) {
    throw new Error(`upsert into jobs failed: ${error.message}`);
  }

  return data?.length ?? 0;
}
