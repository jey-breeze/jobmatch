import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { PoliteFetcher } from '../fetch';

const processCandidates = vi.fn();
const existingSlugs = vi.fn();
vi.mock('../registry/candidates', () => ({
  processCandidates: (...args: unknown[]) => processCandidates(...args),
  existingSlugs: (...args: unknown[]) => existingSlugs(...args),
}));

const { drainBoardQueue } = await import('../registry/board-queue');

type Row = { ats_platform: string; ats_slug: string };

/** Just enough of the Supabase client for the queue: one select, and deletes. */
function fakeClient(rows: Row[]) {
  const deleted: string[] = [];
  const client = {
    from: () => ({
      select: () => {
        const chain = {
          order: () => chain,
          limit: async () => ({ data: rows, error: null }),
        };
        return chain;
      },
      delete: () => {
        const filters: Record<string, string> = {};
        const chain = {
          eq: (col: string, value: string) => {
            filters[col] = value;
            if (Object.keys(filters).length === 2) {
              deleted.push(`${filters.ats_platform}:${filters.ats_slug}`);
              return Promise.resolve({ error: null });
            }
            return chain;
          },
        };
        return chain;
      },
    }),
  };
  return { client: client as unknown as SupabaseClient<Database>, deleted };
}

const fetcher = {} as PoliteFetcher;

beforeEach(() => {
  processCandidates.mockReset();
  existingSlugs.mockReset();
});

describe('drainBoardQueue', () => {
  it('does nothing on an empty queue', async () => {
    const { client } = fakeClient([]);
    expect(await drainBoardQueue(client, fetcher, [], 50)).toEqual({ read: 0, known: 0, candidates: [], counts: null });
    expect(processCandidates).not.toHaveBeenCalled();
  });

  it('runs new boards through discovery as extension candidates and dequeues the settled ones', async () => {
    const { client, deleted } = fakeClient([
      { ats_platform: 'lever', ats_slug: 'meds' },
      { ats_platform: 'greenhouse', ats_slug: 'known-co' },
      { ats_platform: 'ashby', ats_slug: 'flaky' },
      { ats_platform: 'ashby', ats_slug: 'gone' },
    ]);
    existingSlugs.mockResolvedValue(new Set(['greenhouse:known-co']));
    processCandidates.mockImplementation(async (_s, _f, _b, candidates) => ({
      valid: 1, dead: 1, transient: 1, allowed: 1, pending: 0, blocked: 0, inserted: 1,
      results: [
        { ...candidates[0], outcome: 'valid' },
        { ...candidates[1], outcome: 'transient_error' },
        { ...candidates[2], outcome: 'not_found' },
      ],
    }));

    const result = await drainBoardQueue(client, fetcher, [], 50);

    expect(processCandidates).toHaveBeenCalledWith(
      client,
      fetcher,
      [],
      [
        { platform: 'lever', slug: 'meds' },
        { platform: 'ashby', slug: 'flaky' },
        { platform: 'ashby', slug: 'gone' },
      ],
      'extension',
    );
    expect(result.read).toBe(4);
    expect(result.known).toBe(1);
    // Known and settled boards leave the queue; the transient one waits.
    expect(deleted.sort()).toEqual(['ashby:gone', 'greenhouse:known-co', 'lever:meds']);
  });
});
