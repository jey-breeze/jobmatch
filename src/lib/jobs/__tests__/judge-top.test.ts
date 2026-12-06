import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';

// Only the orchestration is under test: which jobs get judged, what is
// claimed, what is stored and rescored. The model call and scoring are fakes.
const structured = vi.fn();
const claimLlmCalls = vi.fn();
const rescoreMatchesForJobs = vi.fn();
const loadVerdicts = vi.fn();

vi.mock('@/lib/llm', () => ({
  HAIKU_MODEL: 'haiku',
  isLlmEnabled: () => true,
  structured: (...a: unknown[]) => structured(...a),
}));
vi.mock('@/lib/matching/llmBudget', () => ({
  REQUIREMENT_JUDGE_DAILY_CALL_CAP: 120,
  claimLlmCalls: (...a: unknown[]) => claimLlmCalls(...a),
}));
vi.mock('@/lib/matching/score', () => ({
  loadMatchProfile: async () => ({ profile: {}, resume: null, resumeText: 'x', resumeId: 'resume-1' }),
  loadVerdicts: (...a: unknown[]) => loadVerdicts(...a),
  rescoreMatchesForJobs: (...a: unknown[]) => rescoreMatchesForJobs(...a),
}));

const { judgeTopForUser } = await import('../judge-requirements');

const RESUME = 'Program Manager, Veterans Community Center, 2019-2024';
let probeError: { message: string } | null = null;

function fakeClient(matches: Array<{ job_id: string; labels: string[] }>) {
  const stored: Array<{ job_id: string; verdicts: unknown }> = [];
  const matchQuery = {
    select: () => matchQuery,
    eq: () => matchQuery,
    not: () => matchQuery,
    order: () => matchQuery,
    limit: async () => ({
      data: matches.map((m) => ({
        job_id: m.job_id,
        jobs: { requirements: m.labels.map((label) => ({ label, kind: 'domain', area: null, years: null })) },
      })),
      error: null,
    }),
  };
  const resumeQuery = {
    select: () => resumeQuery,
    eq: () => resumeQuery,
    maybeSingle: async () => ({ data: { raw_text: RESUME }, error: null }),
  };
  const client = {
    from: (table: string) => {
      if (table === 'job_matches') return matchQuery;
      if (table === 'resumes') return resumeQuery;
      return {
        select: () => ({ limit: async () => ({ data: [], error: probeError }) }),
        upsert: async (row: { job_id: string; verdicts: unknown }) => {
          stored.push(row);
          return { error: null };
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, stored };
}

beforeEach(() => {
  structured.mockReset().mockResolvedValue({
    verdicts: [{ index: 0, status: 'met', evidence: 'Program Manager' }],
  });
  claimLlmCalls.mockReset().mockImplementation(async (_s, _u, want: number) => ({ granted: want, error: null }));
  rescoreMatchesForJobs.mockReset().mockResolvedValue(1);
  loadVerdicts.mockReset().mockResolvedValue(new Map());
  probeError = null;
});

describe('judgeTopForUser', () => {
  it('judges, stores against the active resume, and rescores', async () => {
    const { client, stored } = fakeClient([{ job_id: 'a', labels: ['Program management experience'] }]);
    const result = await judgeTopForUser(client, 'user-1');

    expect(result).toEqual({ judged: 1, rescored: 1, error: null });
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ job_id: 'a', resume_id: 'resume-1' });
    expect(stored[0].verdicts).toEqual([
      { label: 'Program management experience', status: 'met', evidence: 'Program Manager' },
    ]);
    expect(rescoreMatchesForJobs).toHaveBeenCalledWith(client, 'user-1', ['a']);
  });

  it('skips jobs already judged against this resume', async () => {
    loadVerdicts.mockResolvedValue(
      new Map([['a', [{ label: 'Program management experience', status: 'met', evidence: 'Program Manager' }]]]),
    );
    const { client } = fakeClient([{ job_id: 'a', labels: ['Program management experience'] }]);
    const result = await judgeTopForUser(client, 'user-1');
    expect(result.judged).toBe(0);
    expect(claimLlmCalls).not.toHaveBeenCalled();
  });

  it('judges again when the posting gained a requirement since', async () => {
    loadVerdicts.mockResolvedValue(
      new Map([['a', [{ label: 'Program management experience', status: 'met', evidence: 'Program Manager' }]]]),
    );
    const { client } = fakeClient([{ job_id: 'a', labels: ['Program management experience', 'Budget ownership'] }]);
    const result = await judgeTopForUser(client, 'user-1');
    expect(result.judged).toBe(1);
  });

  it('claims nothing once past the deadline', async () => {
    const { client } = fakeClient([{ job_id: 'a', labels: ['Program management experience'] }]);
    const result = await judgeTopForUser(client, 'user-1', { deadline: Date.now() - 1 });
    expect(result.judged).toBe(0);
    expect(claimLlmCalls).not.toHaveBeenCalled();
  });

  it('spends nothing while the verdicts table does not exist yet', async () => {
    probeError = { message: 'relation "public.requirement_verdicts" does not exist' };
    const { client } = fakeClient([{ job_id: 'a', labels: ['Program management experience'] }]);
    const result = await judgeTopForUser(client, 'user-1');
    expect(result.error).toContain('unavailable');
    expect(claimLlmCalls).not.toHaveBeenCalled();
    expect(structured).not.toHaveBeenCalled();
  });

  it('reports a failed budget claim', async () => {
    claimLlmCalls.mockResolvedValue({ granted: 0, error: 'denied' });
    const { client } = fakeClient([{ job_id: 'a', labels: ['Program management experience'] }]);
    const result = await judgeTopForUser(client, 'user-1');
    expect(result.error).toContain('denied');
    expect(structured).not.toHaveBeenCalled();
  });
});
