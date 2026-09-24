import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { DEFAULT_STALE_DAYS, reconcileOpenJobs, reconcileUnownedJobs, staleCutoff } from '../runner';

describe('staleCutoff', () => {
  it('looks back the stale window from now', () => {
    expect(staleCutoff(new Date('2026-08-24T12:00:00Z'), 5)).toBe('2026-08-19T12:00:00.000Z');
  });

  it('defaults to the stale-days constant', () => {
    expect(DEFAULT_STALE_DAYS).toBe(5);
  });
});

/**
 * A fake that serves a finite pool of stale jobs through the batching RPC.
 *
 * The RPC closes up to p_batch per call and returns how many; the loop must
 * keep calling until a call returns a short page. This models exactly that,
 * so a regression that stops early (leaving stale jobs open) or never
 * terminates (re-closing nothing forever) both show up.
 */
function fakeReconcile(stalePool: number) {
  const calls: number[] = [];
  let remaining = stalePool;

  const client = {
    rpc: async (_name: string, args: { p_batch: number }) => {
      const n = Math.min(args.p_batch, remaining);
      remaining -= n;
      calls.push(n);
      return { data: n, error: null };
    },
  };

  return { client: client as unknown as SupabaseClient<Database>, calls };
}

describe('reconcileOpenJobs', () => {
  it('closes nothing and calls once when the stale set is empty', async () => {
    const { client, calls } = fakeReconcile(0);
    expect(await reconcileOpenJobs(client, DEFAULT_STALE_DAYS)).toBe(0);
    expect(calls).toEqual([0]);
  });

  it('drains a backlog across bounded calls and stops on the short page', async () => {
    // 1300 stale at a 500 batch: 500, 500, 300, then stop — the 300 is the
    // signal the set is drained, so no needless empty fourth call.
    const { client, calls } = fakeReconcile(1300);
    expect(await reconcileOpenJobs(client, DEFAULT_STALE_DAYS)).toBe(1300);
    expect(calls).toEqual([500, 500, 300]);
  });

  it('makes exactly one extra call when the total is a batch multiple', async () => {
    // 1000 stale: 500, 500, then a third call returns 0 to confirm the set is
    // empty rather than assuming it. One empty call is the price of certainty.
    const { client, calls } = fakeReconcile(1000);
    expect(await reconcileOpenJobs(client, DEFAULT_STALE_DAYS)).toBe(1000);
    expect(calls).toEqual([500, 500, 0]);
  });

  it('stops between batches once its deadline passes, leaving the rest for next run', async () => {
    const { client, calls } = fakeReconcile(5000);
    let minute = 0;
    const now = () => (minute++) * 60_000;
    // Clock reads 0, 1, 2 min: two batches start before the 2-minute deadline.
    expect(await reconcileOpenJobs(client, DEFAULT_STALE_DAYS, { deadline: 2 * 60_000, now })).toBe(1000);
    expect(calls).toEqual([500, 500]);
  });

  it('surfaces an RPC error rather than swallowing it', async () => {
    const client = {
      rpc: async () => ({ data: null, error: { message: 'boom' } }),
    } as unknown as SupabaseClient<Database>;
    await expect(reconcileOpenJobs(client, DEFAULT_STALE_DAYS)).rejects.toThrow('boom');
  });
});

describe('reconcileUnownedJobs', () => {
  it('passes the whole-board types, drains in batches, and stops at its deadline', async () => {
    const calls: Array<{ name: string; types: unknown }> = [];
    let remaining = 1300;
    const client = {
      rpc: async (name: string, args: { p_batch: number; p_whole_board_types: unknown }) => {
        calls.push({ name, types: args.p_whole_board_types });
        const n = Math.min(args.p_batch, remaining);
        remaining -= n;
        return { data: n, error: null };
      },
    } as unknown as SupabaseClient<Database>;

    expect(await reconcileUnownedJobs(client, DEFAULT_STALE_DAYS)).toBe(1300);
    expect(calls.every((c) => c.name === 'reconcile_unowned_jobs_batch')).toBe(true);
    expect((calls[0].types as string[]).slice().sort()).toEqual(['ashby', 'greenhouse', 'lever']);

    remaining = 5000;
    calls.length = 0;
    let minute = 0;
    await reconcileUnownedJobs(client, DEFAULT_STALE_DAYS, { deadline: 60_000, now: () => (minute++) * 60_000 });
    expect(calls).toHaveLength(1);
  });

  it('surfaces an RPC error', async () => {
    const client = { rpc: async () => ({ data: null, error: { message: 'boom' } }) } as unknown as SupabaseClient<Database>;
    await expect(reconcileUnownedJobs(client)).rejects.toThrow('boom');
  });
});
