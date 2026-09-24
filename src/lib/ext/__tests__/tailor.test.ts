import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';

const planForUser = vi.fn();
const claimEntitlement = vi.fn();
const claimLlmCalls = vi.fn();
const tailorResumeForUser = vi.fn();
const isLlmEnabled = vi.fn();

vi.mock('@/lib/entitlements/plan', () => ({ planForUser: (...a: unknown[]) => planForUser(...a) }));
vi.mock('@/lib/entitlements/claim', () => ({ claimEntitlement: (...a: unknown[]) => claimEntitlement(...a) }));
vi.mock('@/lib/matching/llmBudget', () => ({ claimLlmCalls: (...a: unknown[]) => claimLlmCalls(...a) }));
vi.mock('@/lib/resume/tailor', () => ({ tailorResumeForUser: (...a: unknown[]) => tailorResumeForUser(...a) }));
vi.mock('@/lib/llm', () => ({ isLlmEnabled: () => isLlmEnabled() }));

const { resumeFilename, tailorForExtension } = await import('../tailor');

const USER = 'user-1';
const JOB = '11111111-1111-4111-8111-111111111111';

const CONTENT = {
  header: { name: 'Jordan Álvarez' },
  summary: 'Analyst.',
  experience: [{ role: 'Analyst', org: 'Acme', dates: '2020 – 2024', location: 'Austin', bullets: ['Did things'] }],
  raw: '',
  ats_score: 81,
  human_score: 70,
  keywords_matched: [],
  keywords_missing: [],
  gap_analysis: [],
};

/** The three preflight reads: the user's match, a résumé, the job's company. */
function client(opts: { match?: boolean; resume?: boolean } = {}) {
  const { match = true, resume = true } = opts;
  const rows: Record<string, unknown> = {
    job_matches: match ? { job_id: JOB } : null,
    resumes: resume ? { id: 'r1' } : null,
    jobs: { company: 'Acme Corp' },
  };
  const chain = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: rows[table], error: null }),
    };
    return q;
  };
  return { from: (table: string) => chain(table) } as unknown as SupabaseClient<Database>;
}

beforeEach(() => {
  vi.clearAllMocks();
  planForUser.mockResolvedValue('pro');
  claimEntitlement.mockResolvedValue({ granted: 1, error: null });
  claimLlmCalls.mockResolvedValue({ granted: 1, error: null });
  tailorResumeForUser.mockResolvedValue({ content: CONTENT, documentId: 'doc-1' });
  isLlmEnabled.mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('tailorForExtension', () => {
  it('returns a PDF, named for the candidate and employer', async () => {
    const file = await tailorForExtension(client(), USER, { jobId: JOB, mode: 'polish', format: 'pdf' });
    if (!file.ok) throw new Error(file.message);
    expect(file.mime).toBe('application/pdf');
    expect(file.filename).toBe('Jordan_Alvarez_Resume_Acme_Corp.pdf');
    expect(new TextDecoder().decode(file.bytes.slice(0, 5))).toBe('%PDF-');
    expect(file).toMatchObject({ atsScore: 81, documentId: 'doc-1' });
    expect(tailorResumeForUser).toHaveBeenCalledWith(expect.anything(), USER, JOB, 'polish');
  });

  it('returns a DOCX when asked', async () => {
    const file = await tailorForExtension(client(), USER, { jobId: JOB, mode: 'rewrite', format: 'docx' });
    if (!file.ok) throw new Error(file.message);
    expect(file.mime).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(file.filename.endsWith('.docx')).toBe(true);
    expect(file.bytes[0]).toBe(0x50); // "PK": a zip
  });

  it('refuses beta users before anything is read or spent', async () => {
    planForUser.mockResolvedValue('beta');
    expect(await tailorForExtension(client(), USER, { jobId: JOB, mode: 'polish', format: 'pdf' })).toMatchObject({
      ok: false,
      status: 402,
      error: 'upgrade',
    });
    expect(claimEntitlement).not.toHaveBeenCalled();
    expect(claimLlmCalls).not.toHaveBeenCalled();
    expect(tailorResumeForUser).not.toHaveBeenCalled();
  });

  it('refuses a job outside the user’s feed, and a user with no résumé, without spending', async () => {
    expect(await tailorForExtension(client({ match: false }), USER, { jobId: JOB, mode: 'polish', format: 'pdf' })).toMatchObject({
      status: 404,
      error: 'not_found',
    });
    expect(await tailorForExtension(client({ resume: false }), USER, { jobId: JOB, mode: 'polish', format: 'pdf' })).toMatchObject({
      status: 409,
      error: 'no_resume',
    });
    isLlmEnabled.mockReturnValue(false);
    expect(await tailorForExtension(client(), USER, { jobId: JOB, mode: 'polish', format: 'pdf' })).toMatchObject({
      status: 503,
      error: 'unavailable',
    });
    expect(claimLlmCalls).not.toHaveBeenCalled();
    expect(tailorResumeForUser).not.toHaveBeenCalled();
  });

  it('stops at a spent allowance or daily AI limit', async () => {
    claimEntitlement.mockResolvedValueOnce({ granted: 0, error: null });
    expect(await tailorForExtension(client(), USER, { jobId: JOB, mode: 'polish', format: 'pdf' })).toMatchObject({
      status: 429,
      error: 'limit',
    });
    claimLlmCalls.mockResolvedValueOnce({ granted: 0, error: null });
    expect(await tailorForExtension(client(), USER, { jobId: JOB, mode: 'polish', format: 'pdf' })).toMatchObject({
      status: 429,
      error: 'limit',
    });
    expect(tailorResumeForUser).not.toHaveBeenCalled();
  });

  it('reports a failed tailor without leaking its message', async () => {
    tailorResumeForUser.mockResolvedValue({ error: 'AI tailoring failed. Please try again in a moment.' });
    expect(await tailorForExtension(client(), USER, { jobId: JOB, mode: 'polish', format: 'pdf' })).toMatchObject({
      status: 502,
      error: 'tailor_failed',
    });
  });
});

describe('resumeFilename', () => {
  it('keeps names ASCII and short', () => {
    expect(resumeFilename('Jordan Álvarez', 'Acme, Inc.', 'pdf')).toBe('Jordan_Alvarez_Resume_Acme_Inc.pdf');
    expect(resumeFilename(null, null, 'docx')).toBe('Resume.docx');
    expect(resumeFilename('Zoë "Z" O’Neil', 'NVIDIA', 'pdf')).toBe('Zoe_Z_O_Neil_Resume_NVIDIA.pdf');
  });
});
