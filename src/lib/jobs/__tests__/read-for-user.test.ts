import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';

// The three collaborators that do I/O or cost money are replaced, so this
// tests only the decisions readTopUnreadForUser makes: what to read, when to
// stop, what to claim, and what to rescore.
const readPosting = vi.fn();
const claimLlmCalls = vi.fn();
const rescoreMatchesForJobs = vi.fn();

vi.mock('../read-posting', () => ({ readPosting: (...a: unknown[]) => readPosting(...a) }));
vi.mock('@/lib/matching/llmBudget', () => ({
  DESCRIPTION_DAILY_CALL_CAP: 120,
  claimLlmCalls: (...a: unknown[]) => claimLlmCalls(...a),
}));
vi.mock('@/lib/matching/score', () => ({
  rescoreMatchesForJobs: (...a: unknown[]) => rescoreMatchesForJobs(...a),
}));

const { readTopUnreadForUser } = await import('../read-for-user');

const LONG = 'x'.repeat(400);

interface Row {
  job_id: string;
  jobs: { title: string; company: string; description: string | null };
}

/** A fake client: the unread-matches query returns `rows`; job updates are recorded. */
function fakeClient(rows: Row[]) {
  const updates: string[] = [];
  const query = {
    select: () => query,
    eq: () => query,
    is: () => query,
    order: () => query,
    limit: async () => ({ data: rows, error: null }),
  };
  const client = {
    from: (table: string) =>
      table === 'job_matches'
        ? query
        : {
            update: () => ({
              eq: async (_col: string, id: string) => {
                updates.push(id);
                return { error: null };
              },
            }),
          },
  };
  return { client: client as unknown as SupabaseClient<Database>, updates };
}

const row = (id: string, description: string | null = LONG): Row => ({
  job_id: id,
  jobs: { title: 'Program Manager', company: 'Acme', description },
});

beforeEach(() => {
  readPosting.mockReset().mockResolvedValue({ synopsis: 's', requirements: [] });
  claimLlmCalls.mockReset().mockImplementation(async (_s, _u, want: number) => ({ granted: want, error: null }));
  rescoreMatchesForJobs.mockReset().mockResolvedValue(2);
});

describe('readTopUnreadForUser', () => {
  it('reads the unread jobs, stores them, and rescores exactly those', async () => {
    const { client, updates } = fakeClient([row('a'), row('b')]);
    const result = await readTopUnreadForUser(client, 'user-1');

    expect(result).toEqual({ read: 2, rescored: 2, error: null });
    expect(updates.sort()).toEqual(['a', 'b']);
    expect(rescoreMatchesForJobs).toHaveBeenCalledWith(client, 'user-1', expect.arrayContaining(['a', 'b']));
  });

  it('skips descriptions too short to read, without spending budget on them', async () => {
    const { client } = fakeClient([row('a'), row('short', 'too short')]);
    await readTopUnreadForUser(client, 'user-1');
    expect(claimLlmCalls).toHaveBeenCalledWith(client, 'user-1', 1, 120);
  });

  it('reads no more than the budget grants', async () => {
    claimLlmCalls.mockResolvedValue({ granted: 1, error: null });
    const { client, updates } = fakeClient([row('a'), row('b'), row('c')]);
    const result = await readTopUnreadForUser(client, 'user-1');
    expect(result.read).toBe(1);
    expect(updates).toEqual(['a']);
  });

  it('does nothing, and claims nothing, once past the deadline', async () => {
    const { client } = fakeClient([row('a')]);
    const result = await readTopUnreadForUser(client, 'user-1', { deadline: Date.now() - 1 });
    expect(result).toEqual({ read: 0, rescored: 0, error: null });
    expect(claimLlmCalls).not.toHaveBeenCalled();
    expect(readPosting).not.toHaveBeenCalled();
  });

  it('reports a failed budget claim rather than treating it as nothing to read', async () => {
    claimLlmCalls.mockResolvedValue({ granted: 0, error: '42501: denied' });
    const { client } = fakeClient([row('a')]);
    const result = await readTopUnreadForUser(client, 'user-1');
    expect(result.error).toContain('42501');
    expect(readPosting).not.toHaveBeenCalled();
  });

  it('does not rescore when no read succeeded', async () => {
    readPosting.mockResolvedValue(null);
    const { client } = fakeClient([row('a')]);
    const result = await readTopUnreadForUser(client, 'user-1');
    expect(result.read).toBe(0);
    expect(rescoreMatchesForJobs).not.toHaveBeenCalled();
  });
});
