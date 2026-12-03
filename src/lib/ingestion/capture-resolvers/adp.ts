import * as z from 'zod/mini';
import { htmlToText, MAX_DESCRIPTION_CHARS, type PageJob } from '@/lib/ext/page-job';
import { formatLocations, type CaptureResolver } from './resolver';

/**
 * ADP Workforce Now career centers:
 *   https://workforcenow[.cloud].adp.com/mascsr/default/mdf/recruitment/recruitment.html
 *     ?cid=<career center id>&ccId=<…>&jobId=<posting>&lang=en_US
 *
 * The page is an app that draws itself in the browser: no job data in the
 * HTML, a tab titled "Career Center | Recruitment", and the visible text
 * starts with "Join Our Talent Community". Read as a page, the panel showed
 * that text as the posting (2026-12-02).
 *
 * The page loads the posting from ADP's public career-center API on its own
 * host, verified live 2026-12-02 (workforcenow.cloud.adp.com; the same path on
 * workforcenow.adp.com answered 404 for that tenant, so the request stays on
 * the page's host):
 *   GET /mascsr/default/careercenter/public/events/staffing/v1/job-requisitions/<jobId>?cid=…&lang=…[&ccId=…]
 *   { requisitionTitle, requisitionDescription (HTML), requisitionLocations:
 *     [{ address: { cityName, countrySubdivisionLevel1: { codeValue } },
 *        nameCode: { shortName } }], workLevelCode: { shortName }, postDate }
 * The URL's jobId is the posting's ExternalJobID. No cookies needed.
 *
 * The API names no employer anywhere, so the company comes from the posting's
 * own "About us" section when it opens with the company's name; otherwise
 * capture.ts asks the page reader for it.
 */

const HOSTS = new Set(['workforcenow.adp.com', 'workforcenow.cloud.adp.com']);
const RECRUITMENT_PATH = '/mascsr/default/mdf/recruitment/recruitment.html';

const locationSchema = z.object({
  address: z.nullish(
    z.object({
      cityName: z.nullish(z.string()),
      countrySubdivisionLevel1: z.nullish(z.object({ codeValue: z.nullish(z.string()) })),
    }),
  ),
  nameCode: z.nullish(z.object({ shortName: z.nullish(z.string()) })),
});

const responseSchema = z.object({
  requisitionTitle: z.string(),
  requisitionDescription: z.nullish(z.string()),
  requisitionLocations: z.nullish(z.array(locationSchema)),
  workLevelCode: z.nullish(z.object({ shortName: z.nullish(z.string()) })),
  postDate: z.nullish(z.string()),
});

interface AdpTarget {
  cid: string;
  jobId: string;
  lang: string;
  ccId: string | null;
}

function targetOf(url: URL): AdpTarget | null {
  if (url.protocol !== 'https:' || !HOSTS.has(url.hostname) || url.pathname !== RECRUITMENT_PATH) return null;
  const cid = url.searchParams.get('cid') ?? '';
  const jobId = url.searchParams.get('jobId') ?? '';
  const lang = url.searchParams.get('lang') ?? 'en_US';
  const ccId = url.searchParams.get('ccId');
  // Each value goes into the request, so each must look exactly like ADP's.
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(cid)) return null;
  if (!/^\d{1,12}$/.test(jobId)) return null;
  if (!/^[a-z]{2}_[A-Z]{2}$/.test(lang)) return null;
  if (ccId !== null && !/^\d{1,15}_\d{1,6}$/.test(ccId)) return null;
  return { cid, jobId, lang, ccId };
}

/** "Austin, TX", or the location's short name ("US" reads as United States). */
function placeOf(location: z.infer<typeof locationSchema>): string | null {
  const city = location.address?.cityName?.trim();
  const region = location.address?.countrySubdivisionLevel1?.codeValue?.trim();
  if (city) return region ? `${city}, ${region}` : city;
  const short = location.nameCode?.shortName?.trim();
  if (!short) return region || null;
  return /^(US|USA)$/i.test(short) ? 'United States' : short;
}

/** Words that, right after a name, say the "About us" paragraph opens with the company. */
const ABOUT_VERB =
  /^(is|are|was|has|have|builds|helps|provides|offers|creates|makes|delivers|develops|designs|serves|empowers|enables|exists|was founded|specializes|operates|connects|powers)\b/i;

/**
 * The employer from a posting's "About us" (or "About <Company>", "Who we
 * are") section, when its first sentence starts with the name: "About Us\n
 * Procurement Partners builds easy-to-use software…" gives Procurement
 * Partners. Null when the section isn't there or doesn't open that way.
 */
export function companyFromAbout(text: string): string | null {
  const heading = /(?:^|\n)\s*(?:about (?:us|the company)|who we are)\s*:?\s*\n+\s*([^\n]+)/i.exec(text);
  const aboutNamed = /(?:^|\n)\s*[Aa]bout ([A-Z][\w&.' -]{1,50}?)\s*:?\s*\n/.exec(text);
  if (aboutNamed && !/^(the role|the job|the position|the team|you|us|this role)$/i.test(aboutNamed[1].trim())) {
    return aboutNamed[1].trim();
  }
  if (!heading) return null;
  const words = heading[1].trim().split(/\s+/);
  // The name is the run of words before the verb: "Procurement Partners builds".
  for (let i = 1; i <= Math.min(6, words.length - 1); i++) {
    if (ABOUT_VERB.test(words.slice(i).join(' '))) {
      const name = words.slice(0, i).join(' ').replace(/[,.:;]+$/, '');
      // A name starts with a capital, and isn't a pronoun or a generic opener.
      if (/^[A-Z0-9]/.test(name) && !/^(we|our|it|this|they|the company|at)\b/i.test(name)) return name;
      return null;
    }
  }
  return null;
}

export const adpResolver: CaptureResolver = {
  name: 'adp',

  requestFor(url) {
    const target = targetOf(url);
    if (!target) return null;
    const query = new URLSearchParams({ cid: target.cid, lang: target.lang });
    if (target.ccId) query.set('ccId', target.ccId);
    return `https://${url.hostname}/mascsr/default/careercenter/public/events/staffing/v1/job-requisitions/${target.jobId}?${query}`;
  },

  parse(body, url) {
    const parsed = responseSchema.safeParse(body);
    if (!targetOf(url) || !parsed.success) return null;
    const job = parsed.data;
    const title = job.requisitionTitle.trim();
    if (!title) return null;

    // htmlToText drops tags with their attributes, so the logo ADP embeds as
    // a base64 image in the description doesn't reach the text.
    const description = job.requisitionDescription ? htmlToText(job.requisitionDescription) : '';
    let location = formatLocations((job.requisitionLocations ?? []).map(placeOf));
    // ADP has no remote flag; postings say it in their own "Location:" line.
    if (/(?:^|\n)\s*location\s*:[^\n]*\bremote\b/i.test(description) && !/remote/i.test(location ?? '')) {
      location = location ? `Remote · ${location}` : 'Remote';
    }

    return {
      url: url.toString(),
      title,
      company: companyFromAbout(description),
      location,
      description:
        description.length > MAX_DESCRIPTION_CHARS ? `${description.slice(0, MAX_DESCRIPTION_CHARS)}…` : description,
      datePosted: job.postDate ?? null,
      employmentType: job.workLevelCode?.shortName?.trim().toLowerCase() || null,
      source: 'structured',
      looksLikeJob: true,
    } satisfies PageJob;
  },
};
