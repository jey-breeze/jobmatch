import { beforeEach, describe, expect, it, vi } from 'vitest';

const rescore = vi.fn(async () => 72);
vi.mock('../save-capture', () => ({
  rescoreForUser: (...args: unknown[]) => rescore(...(args as [])),
  llmClaimer: () => async () => false,
}));

const { editableJob, editSavedJob } = await import('../edit-job');

const ME = 'user-me';
const JOB = 'job-1';

interface Setup {
  job?: Record<string, unknown> | null;
  owners?: string[];
  updateError?: { code: string; message: string } | null;
}

/** A stand-in for the service client: just the calls edit-job makes, recorded. */
function fakeClient({ job, owners = [ME], updateError = null }: Setup) {
  const writes: { table: string; op: 'update' | 'delete'; values?: Record<string, unknown>; filters: [string, unknown][] }[] = [];
  const row = job === undefined ? baseRow() : job;

  const builder = (table: string) => {
    const filters: [string, unknown][] = [];
    let op: 'select' | 'update' | 'delete' = 'select';
    let values: Record<string, unknown> | undefined;
    const result = () => {
      if (op !== 'select') {
        writes.push({ table, op, values, filters });
        return { data: null, error: table === 'jobs' ? updateError : null };
      }
      if (table === 'jobs') return { data: row, error: null };
      if (table === 'job_matches') return { data: owners.map((user_id) => ({ user_id })), error: null };
      return { data: null, error: null };
    };
    const chain = {
      select: () => chain,
      update: (v: Record<string, unknown>) => {
        op = 'update';
        values = v;
        return chain;
      },
      delete: () => {
        op = 'delete';
        return chain;
      },
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return chain;
      },
      limit: () => chain,
      maybeSingle: async () => result(),
      single: async () => result(),
      then: (resolve: (r: unknown) => void) => resolve(result()),
    };
    return chain;
  };

  return { client: { from: builder } as never, writes };
}

function baseRow(over: Record<string, unknown> = {}) {
  return {
    source_type: 'extension',
    title: 'Careers | Aleph',
    company: 'Getaleph',
    location: null,
    url: 'https://www.getaleph.com/careers?ashby_jid=b5bae0ef',
    description: 'Join us.',
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    salary_period: 'year',
    company_id: null,
    posted_at: '2026-12-01T00:00:00.000Z',
    ...over,
  };
}

const FIELDS = {
  title: 'Engagement Associate, Partnerships',
  company: 'Aleph',
  location: 'Remote',
  url: 'https://www.getaleph.com/careers?ashby_jid=b5bae0ef',
  salary: '$110k – $130k',
  description: 'Own relationships with partner agencies. Salary: $110,000 - $130,000 per year.',
};

beforeEach(() => rescore.mockClear());

describe('editableJob', () => {
  it('opens a job the person saved or added, theirs alone', async () => {
    const { client } = fakeClient({});
    expect(await editableJob(client, ME, JOB)).toMatchObject({ ok: true, job: { title: 'Careers | Aleph' } });
  });

  it("refuses a job board's listing, a shared save, and someone else's job", async () => {
    expect(await editableJob(fakeClient({ job: baseRow({ source_type: 'greenhouse' }) }).client, ME, JOB)).toMatchObject({
      ok: false,
      message: expect.stringContaining('job board'),
    });
    expect(await editableJob(fakeClient({ owners: [ME, 'user-other'] }).client, ME, JOB)).toMatchObject({
      ok: false,
      message: expect.stringContaining('Someone else saved'),
    });
    expect(await editableJob(fakeClient({ owners: ['user-other'] }).client, ME, JOB)).toMatchObject({
      ok: false,
      message: 'This job isn’t in your Weavio.',
    });
  });
});

describe('editSavedJob', () => {
  it('rewrites the row like ingestion would, clears what was read from the old text, and rescores', async () => {
    const { client, writes } = fakeClient({});
    expect(await editSavedJob(client, ME, JOB, FIELDS)).toEqual({ ok: true });

    const update = writes.find((w) => w.table === 'jobs' && w.op === 'update');
    expect(update?.filters).toEqual([
      ['id', JOB],
      ['source_type', 'extension'],
    ]);
    expect(update?.values).toMatchObject({
      title: 'Engagement Associate, Partnerships',
      company: 'Aleph',
      location: 'Remote',
      remote_mode: 'remote',
      salary_min: 110000,
      salary_max: 130000,
      synopsis: null,
      requirements: null,
    });
    // Where and when it was found stay as they were.
    expect(update?.values).not.toHaveProperty('source_type');
    expect(update?.values).not.toHaveProperty('company_id');
    expect(update?.values).not.toHaveProperty('posted_at');

    expect(writes.find((w) => w.table === 'requirement_verdicts')).toMatchObject({
      op: 'delete',
      filters: [
        ['user_id', ME],
        ['job_id', JOB],
      ],
    });
    expect(rescore).toHaveBeenCalledTimes(1);
  });

  it('changes nothing when the job may not be edited, or the pay is unreadable', async () => {
    const shared = fakeClient({ owners: [ME, 'user-other'] });
    expect(await editSavedJob(shared.client, ME, JOB, FIELDS)).toMatchObject({ ok: false });
    const badPay = fakeClient({});
    expect(await editSavedJob(badPay.client, ME, JOB, { ...FIELDS, salary: 'competitive' })).toMatchObject({
      ok: false,
      message: expect.stringContaining('salary'),
    });
    expect([...shared.writes, ...badPay.writes]).toEqual([]);
    expect(rescore).not.toHaveBeenCalled();
  });

  it('says so when the edit matches another saved job', async () => {
    const { client } = fakeClient({ updateError: { code: '23505', message: 'duplicate key' } });
    expect(await editSavedJob(client, ME, JOB, FIELDS)).toEqual({
      ok: false,
      message: 'Weavio already has a job with this title, company and location.',
    });
  });
});
