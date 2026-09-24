import { z } from 'zod';
import { htmlToText, MAX_DESCRIPTION_CHARS, type PageJob } from '@/lib/ext/page-job';
import { formatLocations, isSafeSegment, sameSiteUrl, type CaptureResolver } from './resolver';

/**
 * Workday career sites: `<tenant>.wd<N>.myworkdayjobs.com/[<locale>/]<site>/...`
 * with the posting at `/job/<location>/<id>` (its own page) or `/details/<id>`
 * (opened beside the search results on a desktop-width window, where the page
 * has no JSON-LD and titles itself with the site name).
 *
 * Both resolve through Workday's public per-job endpoint, verified live
 * 2026-09-23 on the NVIDIA, Salesforce, Target and Adobe tenants:
 *   GET /wday/cxs/<tenant>/<site>/job/<id>
 *   { jobPostingInfo: { title, jobDescription (HTML), location,
 *     additionalLocations?, startDate, timeType, remoteType?, externalUrl },
 *     hiringOrganization: { name } }
 * It needs no cookies. Sites on `myworkdaysite.com` use a different layout and
 * fall back to the page for now.
 */

const HOST = /^([a-z0-9-]+)\.wd\d{1,3}\.myworkdayjobs\.com$/;
const LOCALE = /^[a-z]{2}(-[a-z]{2})?$/i;

const responseSchema = z.object({
  jobPostingInfo: z.object({
    title: z.string(),
    jobDescription: z.string().nullish(),
    location: z.string().nullish(),
    additionalLocations: z.array(z.string()).nullish(),
    startDate: z.string().nullish(),
    timeType: z.string().nullish(),
    remoteType: z.string().nullish(),
    externalUrl: z.string().nullish(),
  }),
  hiringOrganization: z.object({ name: z.string().nullish() }).nullish(),
});

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * The brand behind a Workday legal-entity name. Workday reports the hiring
 * entity with its internal code ("2100 NVIDIA USA", "100 Salesforce, Inc.",
 * "1114 Target Enterprise Inc", "ADUS-Adobe Inc."), and the tenant subdomain is
 * the brand as one word, so the words that spell the tenant are the name, in
 * the entity's own casing. When they don't, the entity name without its code
 * and corporate suffix; with no entity name at all, the tenant.
 */
export function workdayEmployer(legalName: string | null | undefined, tenant: string): string {
  const cleaned = (legalName ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\d+\s+/, '')
    .replace(/^[A-Z0-9]{2,6}-(?=\S)/, '');

  const words = cleaned.split(/[\s,]+/).filter(Boolean);
  const want = key(tenant);
  for (let size = 1; size <= 3; size++) {
    for (let i = 0; i + size <= words.length; i++) {
      const span = words.slice(i, i + size);
      if (key(span.join('')) === want) return span.join(' ').replace(/[.,]+$/, '');
    }
  }

  const stripped = cleaned
    .replace(/[,\s]+(inc\.?|llc|l\.?p\.?|ltd\.?|limited|corp\.?|corporation|co\.?|plc|gmbh|usa|us)$/i, '')
    .trim();
  return stripped || tenant.charAt(0).toUpperCase() + tenant.slice(1);
}

interface WorkdayTarget {
  tenant: string;
  site: string;
  id: string;
}

function targetOf(url: URL): WorkdayTarget | null {
  if (url.protocol !== 'https:') return null;
  const host = HOST.exec(url.hostname);
  if (!host) return null;

  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length && LOCALE.test(segments[0])) segments.shift();
  const [site, kind, ...rest] = segments;

  let id: string | undefined;
  if (kind === 'details') id = rest[0];
  // /job/<location>/<id>, optionally followed by /apply; or /job/<id>.
  else if (kind === 'job') id = rest.length >= 2 && rest[1] !== 'apply' ? rest[1] : rest[0];

  if (!isSafeSegment(site) || !isSafeSegment(id)) return null;
  return { tenant: host[1], site, id };
}

export const workdayResolver: CaptureResolver = {
  name: 'workday',

  requestFor(url) {
    const target = targetOf(url);
    if (!target) return null;
    return `https://${url.hostname}/wday/cxs/${target.tenant}/${target.site}/job/${target.id}`;
  },

  parse(body, url) {
    const target = targetOf(url);
    const parsed = responseSchema.safeParse(body);
    if (!target || !parsed.success) return null;
    const info = parsed.data.jobPostingInfo;
    const title = info.title.trim();
    if (!title) return null;

    let location = formatLocations([info.location, ...(info.additionalLocations ?? [])]);
    if (info.remoteType && /\bremote\b/i.test(info.remoteType) && !/remote/i.test(location ?? '')) {
      location = location ? `Remote · ${location}` : 'Remote';
    }
    const description = info.jobDescription ? htmlToText(info.jobDescription) : '';

    return {
      // The posting's own /job/ URL, so a split-view capture and a full-page
      // capture of the same job land on one URL.
      url: sameSiteUrl(info.externalUrl, url, (host) => host === url.hostname),
      title,
      company: workdayEmployer(parsed.data.hiringOrganization?.name, target.tenant),
      location,
      description:
        description.length > MAX_DESCRIPTION_CHARS ? `${description.slice(0, MAX_DESCRIPTION_CHARS)}…` : description,
      datePosted: info.startDate ?? null,
      employmentType: info.timeType?.toLowerCase() ?? null,
      source: 'structured',
      looksLikeJob: true,
    } satisfies PageJob;
  },
};
