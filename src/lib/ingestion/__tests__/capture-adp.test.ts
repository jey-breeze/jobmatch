import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RawPage } from '@/lib/ext/page-job';

const structured = vi.fn(async (): Promise<unknown> => null);
vi.mock('@/lib/llm', () => ({ structured }));

const { adpResolver, companyFromAbout } = await import('../capture-resolvers/adp');
const { resolveKnownAts } = await import('../capture-resolvers');
const { captureJob, companyFromUrl } = await import('../capture');

const PAGE =
  'https://workforcenow.cloud.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=0b8b97dc-792a-403f-9c5e-dc1400ec6f7c&ccId=107556389_3&jobId=19552&lang=en_US';
const API =
  'https://workforcenow.cloud.adp.com/mascsr/default/careercenter/public/events/staffing/v1/job-requisitions/19552?cid=0b8b97dc-792a-403f-9c5e-dc1400ec6f7c&lang=en_US&ccId=107556389_3';

// The shape ADP's public API returned on 2026-12-02, trimmed; the real
// description also carries the company logo as a base64 image.
const ADP_JOB = {
  itemID: '272784172_159',
  clientRequisitionID: '1026',
  organizationalUnits: [],
  postDate: '2026-12-02T01:21:00',
  requisitionTitle: 'Customer Success Manager',
  requisitionDescription:
    '<p><img alt="Procurement" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk"></p>' +
    '<p><b>Position Title: Customer Success Manager</b></p><p><b>Description</b></p>' +
    '<p>Location: United States - Remote</p><p>Reports to: Director, Customer Success</p>' +
    '<p><b>About Us</b></p><p>Procurement Partners builds easy-to-use software that lets healthcare organizations automate their purchasing.</p>' +
    '<ul><li>Own a book of clients</li></ul>',
  requisitionLocations: [
    {
      address: { cityName: '', countrySubdivisionLevel1: { codeValue: '' }, postalCode: '' },
      aliasNames: [],
      nameCode: { shortName: ' US' },
    },
  ],
  workLevelCode: { shortName: 'Full Time' },
  customFieldGroup: { stringFields: [{ nameCode: { codeValue: 'ExternalJobID' }, stringValue: '19552' }] },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

afterEach(() => {
  vi.restoreAllMocks();
  structured.mockReset();
  structured.mockResolvedValue(null);
});

describe('adpResolver.requestFor', () => {
  const request = (u: string) => adpResolver.requestFor(new URL(u));

  it("builds the career-center API request on the page's own host", () => {
    expect(request(PAGE)).toBe(API);
    expect(request(PAGE.replace('workforcenow.cloud.adp.com', 'workforcenow.adp.com'))).toBe(
      API.replace('workforcenow.cloud.adp.com', 'workforcenow.adp.com'),
    );
    expect(request(PAGE.replace('&ccId=107556389_3', '').replace('&lang=en_US', ''))).toBe(
      'https://workforcenow.cloud.adp.com/mascsr/default/careercenter/public/events/staffing/v1/job-requisitions/19552?cid=0b8b97dc-792a-403f-9c5e-dc1400ec6f7c&lang=en_US',
    );
  });

  it('claims only ADP recruitment pages whose values look exactly like ADP’s', () => {
    expect(request(PAGE.replace('workforcenow.cloud.adp.com', 'evil.example'))).toBeNull();
    expect(request(PAGE.replace('workforcenow.cloud.adp.com', 'adp.com.evil.example'))).toBeNull();
    expect(request(PAGE.replace('/recruitment/recruitment.html', '/payroll/home.html'))).toBeNull();
    expect(request(PAGE.replace('https:', 'http:'))).toBeNull();
    expect(request(PAGE.replace('jobId=19552', 'jobId=19552%2F..%2Fadmin'))).toBeNull();
    expect(request(PAGE.replace('jobId=19552', 'jobId=abc'))).toBeNull();
    expect(request(PAGE.replace('cid=0b8b97dc', 'cid=0b8b97dc&x=1'))).toBeNull();
    expect(request(PAGE.replace('lang=en_US', 'lang=en_US%26cid%3Dx'))).toBeNull();
    expect(request(PAGE.replace('ccId=107556389_3', 'ccId=1%2F2'))).toBeNull();
  });
});

describe('adpResolver.parse', () => {
  it('reads the posting, its place, its type, and the company from About Us', () => {
    const job = adpResolver.parse(ADP_JOB, new URL(PAGE));
    expect(job).toMatchObject({
      url: PAGE,
      title: 'Customer Success Manager',
      company: 'Procurement Partners',
      location: 'Remote · United States',
      employmentType: 'full time',
      datePosted: '2026-12-02T01:21:00',
      source: 'structured',
    });
    expect(job?.description).toContain('Own a book of clients');
    expect(job?.description).not.toMatch(/base64|iVBOR|data:image/);
  });

  it('turns down a response without a title, or a page it doesn’t claim', () => {
    expect(adpResolver.parse({ ...ADP_JOB, requisitionTitle: '  ' }, new URL(PAGE))).toBeNull();
    expect(adpResolver.parse({ items: [] }, new URL(PAGE))).toBeNull();
    expect(adpResolver.parse(ADP_JOB, new URL('https://example.com/job'))).toBeNull();
  });
});

describe('companyFromAbout', () => {
  it('takes the name the About section opens with', () => {
    expect(companyFromAbout('Description\nAbout Us\nProcurement Partners builds software.')).toBe('Procurement Partners');
    expect(companyFromAbout('Who we are\nAcme Robotics, Inc. is a maker of robots.')).toBe('Acme Robotics, Inc');
    expect(companyFromAbout('About Hinge Health\nWe help people move.')).toBe('Hinge Health');
  });

  it('gives nothing when the section doesn’t name the company first', () => {
    expect(companyFromAbout('About Us\nWe are a fast-growing team.')).toBeNull();
    expect(companyFromAbout('About the role\nYou will own accounts.')).toBeNull();
    expect(companyFromAbout('Responsibilities\nOwn accounts.')).toBeNull();
  });
});

describe('ADP captures', () => {
  const adpPage: RawPage = {
    url: PAGE,
    docTitle: 'Career Center | Recruitment',
    ogTitle: null,
    ogSiteName: null,
    h1: null,
    jsonLd: [],
    mainText: 'Join Our Talent Community\nCustomer Success Manager\nFull Time\nApply\n...',
  };

  it('never names ADP as the employer from its address', () => {
    expect(companyFromUrl(PAGE)).toBeNull();
  });

  it('reads the posting from the API, with no AI call when About Us names the company', async () => {
    const claim = vi.fn(async () => true);
    const fetchImpl = vi.fn(async () => jsonResponse(ADP_JOB));
    const result = await captureJob(adpPage, claim, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith(API, expect.objectContaining({ redirect: 'error' }));
    expect(claim).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      extraction: 'ats',
      job: { title: 'Customer Success Manager', company: 'Procurement Partners' },
    });
  });

  it('asks the page reader for the company alone when the posting doesn’t say it', async () => {
    structured.mockResolvedValue({ is_job_posting: true, title: 'x', company: 'Procurement Partners', location: null });
    const noAbout = { ...ADP_JOB, requisitionDescription: '<p>Own a book of clients.</p>' };
    const claim = vi.fn(async () => true);
    const result = await captureJob(adpPage, claim, async () => jsonResponse(noAbout));
    expect(claim).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      ok: true,
      extraction: 'ats',
      job: { title: 'Customer Success Manager', company: 'Procurement Partners' },
    });
  });

  it('is resolved by resolveKnownAts', async () => {
    const resolved = await resolveKnownAts(PAGE, async () => jsonResponse(ADP_JOB));
    expect(resolved?.resolver).toBe('adp');
  });
});
