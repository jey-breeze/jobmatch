import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { Job, MatchProfile, Profile } from '@/lib/types';
import { selectLlmCandidates } from '../score';
import {
  claimLlmCalls,
  COACH_DAILY_CALL_CAP,
  DESCRIPTION_DAILY_CALL_CAP,
  EXTENSION_DAILY_CALL_CAP,
  LLM_DAILY_CALL_CAP,
  REQUIREMENT_JUDGE_DAILY_CALL_CAP,
  STUDIO_DAILY_CALL_CAP,
} from '../llmBudget';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'user-1',
    email: 'a@b.c',
    full_name: null,
    target_titles: ['Staff Software Engineer'],
    seniority: ['staff'],
    industries: ['fintech'],
    locations: ['San Francisco'],
    remote_modes: ['remote'],
    min_salary: 200_000,
    salary_currency: 'USD',
    company_sizes: ['growth'],
    dealbreakers: [],
    onboarding_completed_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeMatchProfile(overrides: Partial<Profile> = {}): MatchProfile {
  return { profile: makeProfile(overrides), resume: null };
}

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job-1',
    fingerprint: 'fp-1',
    source_type: 'remotive',
    source_name: 'Remotive',
    external_id: '1',
    title: 'Staff Software Engineer',
    company: 'Acme',
    location: 'Remote',
    remote_mode: 'remote',
    salary_min: 200_000,
    salary_max: 240_000,
    salary_currency: 'USD',
    description: 'Build things with TypeScript and Postgres.',
    url: 'https://example.com/1',
    posted_at: new Date('2026-08-01').toISOString(),
    first_seen_at: new Date('2026-08-01').toISOString(),
    ...overrides,
  };
}

/** Minimal stand-in for the service-role client: only `rpc` is exercised. */
function fakeClient(rpc: (fn: string, args: unknown) => unknown) {
  return { rpc: vi.fn(rpc) } as unknown as SupabaseClient<Database> & {
    rpc: ReturnType<typeof vi.fn>;
  };
}

describe('selectLlmCandidates', () => {
  it('ranks by heuristic score and returns only the top N ids', () => {
    const weak = makeJob({
      id: 'weak',
      title: 'Retail Store Associate',
      description: 'Fold clothes and work a register.',
      remote_mode: 'onsite',
      location: 'Boise, ID',
      salary_min: 35_000,
      salary_max: 40_000,
    });
    const strong = makeJob({ id: 'strong' });

    expect(selectLlmCandidates([weak, strong], makeMatchProfile(), 1)).toEqual(['strong']);
  });

  it('never returns more than topN ids', () => {
    const jobs = Array.from({ length: 10 }, (_, i) => makeJob({ id: `job-${i}` }));

    expect(selectLlmCandidates(jobs, makeMatchProfile(), 3)).toHaveLength(3);
  });

  it('returns everything when there are fewer jobs than topN', () => {
    const jobs = [makeJob({ id: 'a' }), makeJob({ id: 'b' })];

    expect(selectLlmCandidates(jobs, makeMatchProfile(), 40)).toHaveLength(2);
  });

  it('returns nothing for an empty pool', () => {
    expect(selectLlmCandidates([], makeMatchProfile(), 40)).toEqual([]);
  });
});

describe('claimLlmCalls', () => {
  it('returns what the database granted', async () => {
    const client = fakeClient(() => ({ data: 5, error: null }));

    await expect(claimLlmCalls(client, 'user-1', 10)).resolves.toEqual({
      granted: 5,
      error: null,
    });
  });

  it('passes the user, count and cap through to the RPC', async () => {
    const client = fakeClient(() => ({ data: 3, error: null }));

    await claimLlmCalls(client, 'user-9', 3, 42);

    expect(client.rpc).toHaveBeenCalledWith('claim_llm_calls', {
      p_user_id: 'user-9',
      p_count: 3,
      p_cap: 42,
    });
  });

  it('defaults to the daily cap when none is given', async () => {
    const client = fakeClient(() => ({ data: 1, error: null }));

    await claimLlmCalls(client, 'user-1', 1);

    expect(client.rpc).toHaveBeenCalledWith(
      'claim_llm_calls',
      expect.objectContaining({ p_cap: LLM_DAILY_CALL_CAP }),
    );
  });

  it('grants nothing — and does not call the database — for a non-positive want', async () => {
    const client = fakeClient(() => ({ data: 99, error: null }));

    await expect(claimLlmCalls(client, 'user-1', 0)).resolves.toEqual({
      granted: 0,
      error: null,
    });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('fails closed on spend: an RPC error grants 0 rather than spending uncapped', async () => {
    const client = fakeClient(() => ({ data: null, error: { message: 'boom' } }));

    await expect(claimLlmCalls(client, 'user-1', 10)).resolves.toMatchObject({ granted: 0 });
  });

  it('treats a null result as 0 granted', async () => {
    const client = fakeClient(() => ({ data: null, error: null }));

    await expect(claimLlmCalls(client, 'user-1', 10)).resolves.toEqual({
      granted: 0,
      error: null,
    });
  });

  // The bug this shape exists to prevent. `claim_llm_calls` was never granted
  // to `authenticated`, so every claim from the feed returned 42501 and
  // degraded to zero — indistinguishable from a user who had spent their
  // budget. No posting was read for days and nothing said so.
  it('distinguishes a denied claim from a spent budget', async () => {
    const denied = fakeClient(() => ({
      data: null,
      error: { code: '42501', message: 'permission denied for function claim_llm_calls' },
    }));
    const spent = fakeClient(() => ({ data: 0, error: null }));

    const deniedResult = await claimLlmCalls(denied, 'user-1', 10);
    const spentResult = await claimLlmCalls(spent, 'user-1', 10);

    expect(deniedResult.granted).toBe(0);
    expect(spentResult.granted).toBe(0);

    // Same grant, opposite meanings.
    expect(deniedResult.error).toContain('42501');
    expect(spentResult.error).toBeNull();
  });

  it('includes the error code in the reported failure, so the cause is actionable', async () => {
    const client = fakeClient(() => ({
      data: null,
      error: { code: '42501', message: 'permission denied for function claim_llm_calls' },
    }));

    const { error } = await claimLlmCalls(client, 'user-1', 1);

    expect(error).toBe('42501: permission denied for function claim_llm_calls');
  });
});

/**
 * Every path claims against one daily counter, so a cap at or under what
 * another path can spend locks that feature out before the user touches it.
 * The coach (40) and the extension (60) sat under the 120 that feed reading
 * alone can reach, so browsing two pages switched both off for the day.
 */
describe('how the daily caps stack', () => {
  const background = Math.max(DESCRIPTION_DAILY_CALL_CAP, REQUIREMENT_JUDGE_DAILY_CALL_CAP);

  it('puts each user facing feature above everything that can spend before it', () => {
    expect(STUDIO_DAILY_CALL_CAP).toBeGreaterThan(background);
    expect(EXTENSION_DAILY_CALL_CAP).toBeGreaterThan(STUDIO_DAILY_CALL_CAP);
    expect(COACH_DAILY_CALL_CAP).toBeGreaterThan(EXTENSION_DAILY_CALL_CAP);
  });

  it('leaves the coach room for at least two full sessions (about ten calls each)', () => {
    expect(COACH_DAILY_CALL_CAP - EXTENSION_DAILY_CALL_CAP).toBeGreaterThanOrEqual(20);
  });
});
