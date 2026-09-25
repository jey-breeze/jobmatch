import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { bearerMatches, dispatchUsers, isUserId, onboardedUserIds } from '../user-cycle';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('dispatchUsers', () => {
  it('hands every user off, a few at a time', async () => {
    let active = 0;
    let peak = 0;
    const sent: string[] = [];
    const users = Array.from({ length: 25 }, (_, i) => id(i));

    const result = await dispatchUsers(
      users,
      async (userId) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 1));
        sent.push(userId);
        active--;
      },
      5,
    );

    expect(result).toEqual({ dispatched: 25, failed: [] });
    expect(sent.sort()).toEqual([...users].sort());
    expect(peak).toBe(5);
  });

  it('collects failed hand-offs and carries on with the rest', async () => {
    const users = [id(1), id(2), id(3)];
    const result = await dispatchUsers(users, async (userId) => {
      if (userId === id(2)) throw new Error('per-user route answered 401');
    });

    expect(result.dispatched).toBe(2);
    expect(result.failed).toEqual([{ userId: id(2), error: 'per-user route answered 401' }]);
  });

  it('does nothing for no users', async () => {
    const send = vi.fn(async () => {});
    expect(await dispatchUsers([], send)).toEqual({ dispatched: 0, failed: [] });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('isUserId', () => {
  it('accepts a uuid and nothing else', () => {
    expect(isUserId(id(7))).toBe(true);
    expect(isUserId('7b3f0c52-1e7d-4a57-9b1a-2f64c1d0e9ab')).toBe(true);
    expect(isUserId('not-a-uuid')).toBe(false);
    expect(isUserId(`${id(7)}; drop table`)).toBe(false);
    expect(isUserId(42)).toBe(false);
    expect(isUserId(undefined)).toBe(false);
  });
});

describe('bearerMatches', () => {
  it('matches only the exact bearer header', () => {
    expect(bearerMatches('Bearer s3cret', 's3cret')).toBe(true);
    expect(bearerMatches('Bearer s3cre', 's3cret')).toBe(false);
    expect(bearerMatches('Bearer s3cret ', 's3cret')).toBe(false);
    expect(bearerMatches('s3cret', 's3cret')).toBe(false);
    expect(bearerMatches(null, 's3cret')).toBe(false);
  });
});

describe('onboardedUserIds', () => {
  it("reads every page, past PostgREST's 1,000-row cap", async () => {
    const all = Array.from({ length: 2_345 }, (_, i) => ({ id: id(i) }));
    const ranges: Array<[number, number]> = [];
    const query = {
      select: () => query,
      not: () => query,
      order: () => query,
      range: async (from: number, to: number) => {
        ranges.push([from, to]);
        return { data: all.slice(from, to + 1), error: null };
      },
    };
    const client = { from: () => query } as unknown as SupabaseClient<Database>;

    const ids = await onboardedUserIds(client);

    expect(ids).toHaveLength(2_345);
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it('says why when the list fails', async () => {
    const query = {
      select: () => query,
      not: () => query,
      order: () => query,
      range: async () => ({ data: null, error: { message: 'permission denied' } }),
    };
    const client = { from: () => query } as unknown as SupabaseClient<Database>;

    await expect(onboardedUserIds(client)).rejects.toThrow("Couldn't list users: permission denied");
  });
});
