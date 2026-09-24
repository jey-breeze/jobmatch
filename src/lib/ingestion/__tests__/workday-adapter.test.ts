import { describe, expect, it, vi } from 'vitest';
import { workdayAdapter } from '../adapters/workday';

const SITE = 'https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite';
const LIST = 'https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/NVIDIAExternalCareerSite/jobs';

function detail(n: number) {
  return {
    jobPostingInfo: {
      title: `Analyst ${n}`,
      jobDescription: `<p>Role ${n}. Full-time analyst position.</p>`,
      location: 'US, CA, Santa Clara',
      startDate: '2026-09-20',
      timeType: 'Full time',
      externalUrl: `${SITE}/job/US-CA-Santa-Clara/Analyst-${n}_JR${n}`,
    },
    hiringOrganization: { name: '2100 NVIDIA USA' },
  };
}

/** A fake Workday with `total` postings, newest first. */
function fakeWorkday(total: number, opts: { status?: number; failDetail?: (n: number) => boolean } = {}) {
  const calls: { url: string; body?: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url === LIST) {
      if (opts.status) return new Response('{}', { status: opts.status });
      const { offset, limit } = JSON.parse(String(init?.body));
      const postings = Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, i) => ({
        title: `Analyst ${offset + i}`,
        externalPath: `/job/US-CA-Santa-Clara/Analyst-${offset + i}_JR${offset + i}`,
      }));
      return new Response(JSON.stringify({ total: offset === 0 ? total : 0, jobPostings: postings }), { status: 200 });
    }
    const n = Number(/_JR(\d+)$/.exec(url)?.[1]);
    if (opts.failDetail?.(n)) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(detail(n)), { status: 200 });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

describe('workdayAdapter', () => {
  it('pages the search 20 at a time up to the limit and reads each posting', async () => {
    const { fetch, calls } = fakeWorkday(100);
    const jobs = await workdayAdapter.fetchJobs({ site_url: SITE }, { limit: 45, fetch });

    expect(jobs).toHaveLength(45);
    const lists = calls.filter((c) => c.url === LIST);
    expect(lists.map((c) => (c.body as { offset: number }).offset)).toEqual([0, 20, 40]);
    expect(lists.every((c) => (c.body as { limit: number }).limit === 20)).toBe(true);
    expect(jobs[0]).toMatchObject({
      source_type: 'workday',
      source_name: 'Workday: NVIDIA',
      external_id: 'Analyst-0_JR0',
      title: 'Analyst 0',
      company: 'NVIDIA',
      location: 'US, CA, Santa Clara',
      url: `${SITE}/job/US-CA-Santa-Clara/Analyst-0_JR0`,
      posted_at: '2026-09-20T00:00:00.000Z',
    });
  });

  it('stops when the site runs out of postings', async () => {
    const { fetch, calls } = fakeWorkday(7);
    const jobs = await workdayAdapter.fetchJobs({ site_url: `${SITE}/details/x` }, { limit: 50, fetch });
    expect(jobs).toHaveLength(7);
    expect(calls.filter((c) => c.url === LIST)).toHaveLength(1);
  });

  it('passes the search and the display name through', async () => {
    const { fetch, calls } = fakeWorkday(3);
    const jobs = await workdayAdapter.fetchJobs(
      { site_url: SITE, search: ' analyst ', company_name: 'Nvidia Corp' },
      { limit: 50, fetch },
    );
    expect((calls[0].body as { searchText: string }).searchText).toBe('analyst');
    expect(jobs[0]).toMatchObject({ company: 'Nvidia Corp', source_name: 'Workday: Nvidia Corp' });
  });

  it('skips postings withdrawn between the list and the read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fetch } = fakeWorkday(5, { failDetail: (n) => n === 2 });
    const jobs = await workdayAdapter.fetchJobs({ site_url: SITE }, { limit: 50, fetch });
    expect(jobs.map((j) => j.title)).toEqual(['Analyst 0', 'Analyst 1', 'Analyst 3', 'Analyst 4']);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('reports what went wrong with the site', async () => {
    await expect(workdayAdapter.fetchJobs({ site_url: 'https://example.com/jobs' }, { limit: 5, fetch })).rejects.toThrow(
      /myworkdayjobs\.com careers site/,
    );
    await expect(
      workdayAdapter.fetchJobs({ site_url: SITE }, { limit: 5, fetch: fakeWorkday(0, { status: 404 }).fetch }),
    ).rejects.toThrow(/no careers site/);
    await expect(
      workdayAdapter.fetchJobs({ site_url: SITE }, { limit: 5, fetch: fakeWorkday(0, { status: 422 }).fetch }),
    ).rejects.toThrow(/tenant or its wdN/);
    await expect(
      workdayAdapter.fetchJobs(
        { site_url: SITE },
        { limit: 5, fetch: fakeWorkday(3, { failDetail: () => true }).fetch },
      ),
    ).rejects.toThrow(/none of 3 postings/);
  });
});
