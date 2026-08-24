import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { DEFAULT_STALE_DAYS, reconcileOpenJobs, staleCutoff } from '../runner';

describe('staleCutoff', () => {
  it('looks back the stale window from now', () => {
    expect(staleCutoff(new Date('2026-08-24T12:00:00Z'), 5)).toBe('2026-08-19T12:00:00.000Z');
  });

  it('defaults to the stale-days constant', () => {
    expect(DEFAULT_STALE_DAYS).toBe(5);
  });
});

/**
 * A fake `jobs` table for the batched reconcile.
 *
 * The property that matters is the one the batching relies on: closing a page
 * flips is_open false on exactly those rows, so they leave the next page's
 * filter and the loop advances with no cursor. The fake models real filtering
 * and paging so a regression to, say, re-reading page one shows up as a
 * non-terminating loop rather than passing quietly.
 */
function fakeJobs(rows: { id: string; is_open: boolean; last_seen_at: string | null }[]) {
  const reads: number[] = [];
  const updatedBatches: string[][] = [];

  function query() {
    const filters: { open?: boolean; notNull?: boolean; before?: string } = {};
    let cap = Infinity;
    const q = {
      select: () => q,
      eq: (_c: string, v: boolean) => ((filters.open = v), q),
      not: () => ((filters.notNull = true), q),
      lt: (_c: string, v: string) => ((filters.before = v), q),
      order: () => q,
      limit: (n: number) => ((cap = n), q),
      then: (resolve: (r: { data: { id: string }[]; error: null }) => void) => {
        const matched = rows
          .filter(
            (r) =>
              r.is_open === filters.open &&
              (!filters.notNull || r.last_seen_at !== null) &&
              (filters.before === undefined ||
                (r.last_seen_at !== null && r.last_seen_at < filters.before)),
          )
          .slice(0, cap);
        reads.push(matched.length);
        resolve({ data: matched.map((r) => ({ id: r.id })), error: null });
      },
    };
    return q;
  }

  const client = {
    from() {
      return {
        select: () => query(),
        update: (patch: { is_open: boolean }) => ({
          in: async (_c: string, ids: string[]) => {
            updatedBatches.push(ids);
            for (const r of rows) if (ids.includes(r.id)) r.is_open = patch.is_open;
            return { error: null };
          },
        }),
      };
    },
  };

  return { client: client as unknown as SupabaseClient<Database>, reads, updatedBatches };
}

const now = new Date('2026-08-24T12:00:00Z');
const stale = '2026-08-01T00:00:00Z'; // older than the 5-day window
const fresh = '2026-08-24T00:00:00Z'; // inside it

describe('reconcileOpenJobs', () => {
  it('closes only stale, open, dated jobs', async () => {
    const { client, updatedBatches } = fakeJobs([
      { id: 'a', is_open: true, last_seen_at: stale },
      { id: 'b', is_open: true, last_seen_at: fresh },
      { id: 'c', is_open: false, last_seen_at: stale }, // already closed
      { id: 'd', is_open: true, last_seen_at: null }, // never seen a run yet
    ]);
    const closed = await reconcileOpenJobs(client, DEFAULT_STALE_DAYS, now);
    expect(closed).toBe(1);
    expect(updatedBatches.flat()).toEqual(['a']);
  });

  it('returns zero and issues one read when nothing is stale', async () => {
    const { client, reads, updatedBatches } = fakeJobs([
      { id: 'a', is_open: true, last_seen_at: fresh },
    ]);
    expect(await reconcileOpenJobs(client, DEFAULT_STALE_DAYS, now)).toBe(0);
    expect(updatedBatches).toEqual([]);
    expect(reads).toEqual([0]);
  });

  it('pages until the stale set is exhausted, without a cursor', async () => {
    // 4500 stale jobs at a 2000 batch: three reads (2000, 2000, 500), and the
    // loop only terminates because closing each page removes it from the next
    // filter. A re-read of page one would spin here.
    const rows = Array.from({ length: 4500 }, (_, i) => ({
      id: `job-${String(i).padStart(4, '0')}`,
      is_open: true,
      last_seen_at: stale,
    }));
    const { client, reads } = fakeJobs(rows);
    const closed = await reconcileOpenJobs(client, DEFAULT_STALE_DAYS, now);
    expect(closed).toBe(4500);
    expect(reads).toEqual([2000, 2000, 500]);
  });
});
