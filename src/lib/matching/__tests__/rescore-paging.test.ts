import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { rescoreExistingMatches, sameSignals, stableStringify } from '../score';

/**
 * Paging contract for `rescoreExistingMatches`.
 *
 * This exists because the failure it guards is silent. PostgREST caps an
 * unbounded select at 1000 rows and returns them without complaint, so a
 * rescore that "worked" could leave every match past the first thousand
 * holding a stale score — and the feed would sort the fresh ones against the
 * stale ones with nothing to show that it had happened.
 *
 * A fake client, not a live database: the point is the loop's cursor and
 * termination, which are pure control flow over whatever the query returns.
 */

/** Enough of a profile for the scorer to run; the values are not under test. */
const PROFILE = {
  id: 'u1',
  target_titles: ['Program Manager'],
  seniority: [],
  industries: [],
  locations: [],
  remote_modes: [],
  company_sizes: [],
  dealbreakers: [],
  min_salary: null,
  salary_floor: null,
  salary_floor_enabled: false,
  unlisted_pay: 'flag',
};

interface FakeJob {
  id: string;
  title: string;
  company: string;
  location: string | null;
  remote_mode: string | null;
  salary_min: number | null;
  salary_max: number | null;
  description: string | null;
  posted_at: string | null;
  source_type: string;
  dealbreaker_flags: string[];
  education_level: string | null;
  education_equivalent_ok: boolean | null;
  years_experience_min: number | null;
}

/** Chainable stand-in for the handful of PostgREST calls the rescore makes. */
function fakeClient(
  matchIds: string[],
  pageCap = 1000,
  seed = new Map<string, { score: number; signals: unknown }>(),
) {
  const reads: { after: string | null; limit: number }[] = [];
  const upserted: string[] = [];
  const upsertedRows: { job_id: string; score: number; signals: unknown }[] = [];

  function matchQuery() {
    let after: string | null = null;
    let limit = pageCap;
    const q = {
      select: () => q,
      eq: () => q,
      order: () => q,
      limit: (n: number) => {
        limit = Math.min(n, pageCap);
        return q;
      },
      gt: (_col: string, value: string) => {
        after = value;
        return q;
      },
      then: (resolve: (r: { data: unknown[]; error: null }) => void) => {
        reads.push({ after, limit });
        const start = after === null ? 0 : matchIds.indexOf(after) + 1;
        const page = matchIds.slice(start, start + limit).map((id) => ({
          job_id: id,
          score: seed.get(id)?.score,
          // Round-tripped through JSON the way Postgres would return it, so a
          // key-order difference shows up here if the comparison is naive.
          signals: seed.has(id) ? reorderKeys(seed.get(id)!.signals) : null,
          jobs: {
            id,
            title: 'Program Manager',
            company: 'Acme',
            location: null,
            remote_mode: null,
            salary_min: null,
            salary_max: null,
            description: null,
            posted_at: null,
            source_type: 'greenhouse',
            dealbreaker_flags: [],
            education_level: null,
            education_equivalent_ok: null,
            years_experience_min: null,
          } satisfies FakeJob,
        }));
        resolve({ data: page, error: null });
      },
    };
    return q;
  }

  const client = {
    from(table: string) {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: PROFILE, error: null }) }),
          }),
        };
      }
      if (table === 'resumes') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'scoring_weights') {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          }),
        };
      }
      // job_matches
      return {
        select: () => matchQuery(),
        upsert: async (rows: { job_id: string; score: number; signals: unknown }[]) => {
          for (const r of rows) {
            upserted.push(r.job_id);
            upsertedRows.push(r);
          }
          return { error: null };
        },
      };
    },
  };

  return { client: client as unknown as SupabaseClient<Database>, reads, upserted, upsertedRows };
}

/** Rebuilds an object with its keys reversed, mimicking jsonb's reordering. */
function reorderKeys(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(reorderKeys);
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .reverse()
      .map(([k, v]) => [k, reorderKeys(v)]),
  );
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `job-${String(i).padStart(4, '0')}`);

describe('rescoreExistingMatches paging', () => {
  it('covers every match past the 1000-row ceiling', async () => {
    const all = ids(1394);
    const { client, upserted } = fakeClient(all);

    const count = await rescoreExistingMatches(client, 'u1');

    expect(count).toBe(1394);
    expect(upserted).toEqual(all);
  });

  it('advances the cursor instead of refetching page one', async () => {
    const { client, reads } = fakeClient(ids(600));

    await rescoreExistingMatches(client, 'u1');

    expect(reads[0].after).toBeNull();
    expect(reads[1].after).toBe('job-0249');
    expect(reads[2].after).toBe('job-0499');
  });

  it('stops on a short page rather than looping forever', async () => {
    const { client, reads } = fakeClient(ids(10));

    const count = await rescoreExistingMatches(client, 'u1');

    expect(count).toBe(10);
    expect(reads).toHaveLength(1);
  });

  it('handles an empty match set', async () => {
    const { client, upserted } = fakeClient([]);

    expect(await rescoreExistingMatches(client, 'u1')).toBe(0);
    expect(upserted).toEqual([]);
  });

  it('still honours an explicit limit', async () => {
    const { client, upserted } = fakeClient(ids(1000));

    const count = await rescoreExistingMatches(client, 'u1', 300);

    expect(count).toBe(300);
    expect(upserted).toHaveLength(300);
  });
});

describe('rescoreExistingMatches skips unchanged rows', () => {
  // Writing back rows that did not change was most of the cost: at 400
  // matches, reads took ~2s and the writes ~3.5s.
  it('writes nothing on a second pass over identical data', async () => {
    const all = ids(30);
    const first = fakeClient(all);
    const count = await rescoreExistingMatches(first.client, 'u1');
    expect(count).toBe(30);
    expect(first.upserted).toHaveLength(30);

    const seed = new Map(
      first.upsertedRows.map((r) => [r.job_id, { score: r.score, signals: r.signals }]),
    );
    const second = fakeClient(all, 1000, seed);
    const recount = await rescoreExistingMatches(second.client, 'u1');

    expect(second.upserted).toEqual([]);
    // Still reports every match: they were all rescored, they just came out
    // the same. Reporting the write count would read as a failed save.
    expect(recount).toBe(30);
  });

  it('writes only the rows whose score moved', async () => {
    const all = ids(10);
    const first = fakeClient(all);
    await rescoreExistingMatches(first.client, 'u1');

    const seed = new Map(
      first.upsertedRows.map((r) => [r.job_id, { score: r.score, signals: r.signals }]),
    );
    // One row remembered with the wrong score has to be rewritten.
    seed.set(all[3], { score: 1, signals: seed.get(all[3])!.signals });

    const second = fakeClient(all, 1000, seed);
    await rescoreExistingMatches(second.client, 'u1');

    expect(second.upserted).toEqual([all[3]]);
  });
});

describe('stableStringify', () => {
  // The reason the skip needs it: Postgres normalises jsonb key order, so the
  // stored blob and the freshly computed one differ textually while meaning
  // the same thing. A plain JSON.stringify would call every row changed.
  it('is blind to key order at every depth', () => {
    const a = { z: 1, a: { y: 2, b: [3, { d: 4, c: 5 }] } };
    const b = { a: { b: [3, { c: 5, d: 4 }], y: 2 }, z: 1 };
    expect(stableStringify(a)).toBe(stableStringify(b));
    expect(sameSignals(a, b)).toBe(true);
  });

  it('still sees a real difference', () => {
    expect(sameSignals({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameSignals({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameSignals(null, { a: 1 })).toBe(false);
  });

  it('does not confuse array order with key order', () => {
    expect(sameSignals({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });
});
