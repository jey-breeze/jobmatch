/**
 * Drain the boards extension captures queued (`board_candidates`, extension
 * plan Step 1.7) through discovery's own path.
 *
 * A capture on a Greenhouse, Lever, Ashby or Workday posting names the employer's board.
 * Here each queued board gets exactly what a Common Crawl or seed candidate
 * gets: validated against its ATS, run through the agency gate, recorded in
 * `companies` (discovered_via 'extension'), and promoted to a global source by
 * the caller's `promoteAllowedCompanies`. No parallel path: processCandidates
 * is called unchanged.
 *
 * Queue rows leave once they have a definite answer (valid, dead, or already
 * known). A transient failure (rate limit, timeout) stays for the next run,
 * the same retry rule processCandidates applies to discovery.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { BlockListEntry } from '@/lib/ingestion/agency-gate';
import type { PoliteFetcher } from '../fetch';
import { existingSlugs, processCandidates, type ProcessCandidatesResult } from './candidates';
import type { DiscoverablePlatform, DiscoveredSlug } from './discover';

const PLATFORMS: readonly string[] = ['greenhouse', 'lever', 'ashby', 'workday'] satisfies DiscoverablePlatform[];

export interface DrainResult {
  /** Queue rows read this run (most-captured first). */
  read: number;
  /** Already in companies by the time the worker got to them. */
  known: number;
  /** The boards actually validated this run; pass to promoteAllowedCompanies. */
  candidates: DiscoveredSlug[];
  counts: ProcessCandidatesResult | null;
}

async function dequeue(supabase: SupabaseClient<Database>, boards: DiscoveredSlug[]): Promise<void> {
  for (const { platform, slug } of boards) {
    const { error } = await supabase
      .from('board_candidates')
      .delete()
      .eq('ats_platform', platform)
      .eq('ats_slug', slug);
    if (error) console.error(`[board-queue] dequeue ${platform}:${slug} failed: ${error.message}`);
  }
}

export async function drainBoardQueue(
  supabase: SupabaseClient<Database>,
  fetcher: PoliteFetcher,
  blockList: BlockListEntry[],
  max: number,
): Promise<DrainResult> {
  const { data, error } = await supabase
    .from('board_candidates')
    .select('ats_platform, ats_slug')
    .order('captures', { ascending: false })
    .order('first_seen_at', { ascending: true })
    .limit(max);
  if (error) throw new Error(`reading board_candidates failed: ${error.message}`);

  const queued: DiscoveredSlug[] = (data ?? [])
    .filter((row) => PLATFORMS.includes(row.ats_platform))
    .map((row) => ({ platform: row.ats_platform as DiscoverablePlatform, slug: row.ats_slug }));
  if (queued.length === 0) return { read: 0, known: 0, candidates: [], counts: null };

  // Discovery may have found some of these since they were queued.
  const seen = await existingSlugs(supabase);
  const known = queued.filter((b) => seen.has(`${b.platform}:${b.slug}`));
  const fresh = queued.filter((b) => !seen.has(`${b.platform}:${b.slug}`));
  await dequeue(supabase, known);

  const counts = fresh.length
    ? await processCandidates(supabase, fetcher, blockList, fresh, 'extension')
    : null;

  const settled = (counts?.results ?? [])
    .filter((r) => r.outcome !== 'transient_error')
    .map(({ platform, slug }) => ({ platform, slug }));
  await dequeue(supabase, settled);

  return { read: queued.length, known: known.length, candidates: fresh, counts };
}
