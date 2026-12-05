import { describe, expect, it, vi } from 'vitest';
import type { RawPage } from '../../../src/lib/ext/page-job';
import { previewFromAts, readEmbeddedFrame } from '../ats-preview';

const ADP_PAGE =
  'https://workforcenow.cloud.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=0b8b97dc-792a-403f-9c5e-dc1400ec6f7c&ccId=107556389_3&jobId=19552&lang=en_US';

// ADP's public career-center answer, trimmed (see capture-adp.test.ts).
const ADP_JOB = {
  postDate: '2026-12-02T01:21:00',
  requisitionTitle: 'Customer Success Manager',
  requisitionDescription:
    '<p>Location: United States - Remote</p><p><b>About Us</b></p>' +
    '<p>Procurement Partners builds easy-to-use software for healthcare purchasing.</p>',
  requisitionLocations: [{ nameCode: { shortName: 'US' } }],
  workLevelCode: { shortName: 'Full Time' },
};

describe('previewFromAts', () => {
  it("reads an ADP posting from ADP's data, asked for on the page's own host", async () => {
    const run = vi.fn(async () => ADP_JOB);
    const job = await previewFromAts(7, ADP_PAGE, run);
    expect(run).toHaveBeenCalledTimes(1);
    const [tabId, request] = run.mock.calls[0] as unknown as [number, string];
    expect(tabId).toBe(7);
    expect(new URL(request).origin).toBe('https://workforcenow.cloud.adp.com');
    expect(request).toContain('/job-requisitions/19552?');
    expect(job).toMatchObject({
      title: 'Customer Success Manager',
      company: 'Procurement Partners',
      location: 'Remote · United States',
      source: 'structured',
      looksLikeJob: true,
    });
  });

  it('asks nothing when the site keeps its data on another host', async () => {
    const run = vi.fn(async () => ({}));
    // Greenhouse's data is on boards-api.greenhouse.io, not the board's host.
    expect(await previewFromAts(1, 'https://job-boards.greenhouse.io/acme/jobs/4012345', run)).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it('asks nothing on a page no resolver knows', async () => {
    const run = vi.fn(async () => ({}));
    expect(await previewFromAts(1, 'https://careers.example.com/jobs/123', run)).toBeNull();
    expect(await previewFromAts(1, 'not a url', run)).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it('falls back to the page when the lookup fails or answers something else', async () => {
    expect(await previewFromAts(1, ADP_PAGE, async () => null)).toBeNull();
    expect(await previewFromAts(1, ADP_PAGE, async () => ({ unexpected: true }))).toBeNull();
    expect(
      await previewFromAts(1, ADP_PAGE, async () => {
        throw new Error('Cannot access contents of the page');
      }),
    ).toBeNull();
  });
});

describe('readEmbeddedFrame', () => {
  const FRAME = 'https://job-boards.greenhouse.io/embed/job_app?for=artisight&validityToken=abc&token=4519712009';
  // Aleph's Ashby board on getaleph.com/careers?ashby_jid=..., 2026-12-03.
  const ASHBY_FRAME = 'https://jobs.ashbyhq.com/aleph/b5bae0ef-3511-496a-b981-8be8f723bee5?embed=js';
  const read = (url: string, h1: string): RawPage => ({
    url,
    docTitle: h1,
    ogTitle: null,
    ogSiteName: null,
    h1,
    jsonLd: [],
    mainText: '',
  });

  it('picks the frame the page names, out of every readable frame', async () => {
    const frames = [
      read('https://www.youtube.com/embed/x', 'Video'),
      read('https://job-boards.greenhouse.io/embed/job_app?for=artisight&token=4519712009', 'Client Success Manager'),
    ];
    expect((await readEmbeddedFrame(3, FRAME, async () => frames))?.h1).toBe('Client Success Manager');
  });

  const noWait = { wait: async () => {} };

  it('waits for the frame to load the posting after a click inside the board', async () => {
    // The page's address names the posting before the frame has loaded it:
    // first the board list, then an empty shell, then the posting.
    const steps = [
      [read('https://jobs.ashbyhq.com/aleph?embed=js', 'Jobs')],
      [{ ...read(ASHBY_FRAME, ''), h1: null }],
      [read(ASHBY_FRAME, 'Engagement Associate')],
    ];
    let call = 0;
    const collect = vi.fn(async () => steps[Math.min(call++, steps.length - 1)]);
    const found = await readEmbeddedFrame(3, ASHBY_FRAME, collect, noWait);
    expect(found?.h1).toBe('Engagement Associate');
    expect(collect).toHaveBeenCalledTimes(3);
  });

  it('gives up after its attempts, and at once when reading is refused', async () => {
    const collect = vi.fn(async () => [read('https://example.com/', 'Other')]);
    expect(await readEmbeddedFrame(3, FRAME, collect, { ...noWait, attempts: 4 })).toBeNull();
    expect(collect).toHaveBeenCalledTimes(4);
    const refused = vi.fn(async (): Promise<RawPage[]> => {
      throw new Error('Cannot access contents of the page');
    });
    expect(await readEmbeddedFrame(3, FRAME, refused, noWait)).toBeNull();
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('is null when that frame was not readable, or reading fails', async () => {
    expect(await readEmbeddedFrame(3, FRAME, async () => [read('https://example.com/', 'Other')], noWait)).toBeNull();
    expect(
      await readEmbeddedFrame(3, FRAME, async () => {
        throw new Error('Cannot access contents of the page');
      }),
    ).toBeNull();
    expect(await readEmbeddedFrame(3, 'not a url', async () => [])).toBeNull();
  });
});
