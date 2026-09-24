/**
 * A job the browser extension captured, turned into the shape every ingestion
 * adapter produces, so it goes through the same dedupe and insert path.
 *
 * Not a JobSourceAdapter: there is no feed to fetch, one page arrives at a time,
 * and it arrives from a signed-in user. It lives beside the adapters because it
 * uses the same normalization, and so a captured job lands in `jobs` looking
 * exactly like an ingested one.
 *
 * The extension sends the raw page (extension/src/collect.ts). The server runs
 * `interpretPage` on it here, so extraction improves by deploying Weave rather
 * than by shipping an extension update.
 *
 * LLM use: pages with schema.org JobPosting data are used as is, with no call.
 * Only the page-text path asks Claude for the title, employer and location,
 * and only when the caller's budget grants a call. Without one it falls back to
 * what `interpretPage` read.
 */

import { z } from 'zod';
import { structured } from '@/lib/llm';
import {
  interpretPage,
  MAX_JSON_LD_BLOCKS,
  MAX_JSON_LD_CHARS,
  MAX_MAIN_TEXT_CHARS,
  type PageJob,
  type RawPage,
} from '@/lib/ext/page-job';
import type { IngestedJob } from '@/lib/types';
import { resolveKnownAts, type FetchLike } from './capture-resolvers';
import {
  extractSalaryFromDescription,
  inferRemoteModeFrom,
  normalizeText,
  stripBoilerplate,
  truncateDescription,
} from './normalize';

// ---------------------------------------------------------------- payload

const MAX_URL_CHARS = 2048;
const MAX_SHORT_CHARS = 1000;

const shortText = z.string().max(MAX_SHORT_CHARS);

/**
 * The extension's payload, validated. The collector already caps what it
 * sends; these bounds are the server's own, so a modified extension or a
 * hand-built request can't push an unbounded body through the interpreter.
 */
export const rawPageSchema = z.object({
  url: z.string().max(MAX_URL_CHARS),
  docTitle: shortText,
  ogTitle: shortText.nullable(),
  ogSiteName: shortText.nullable(),
  h1: shortText.nullable(),
  jsonLd: z.array(z.string().max(MAX_JSON_LD_CHARS)).max(MAX_JSON_LD_BLOCKS),
  mainText: z.string().max(MAX_MAIN_TEXT_CHARS + 1000),
}) satisfies z.ZodType<RawPage>;

// ---------------------------------------------------------------- url

/**
 * Query parameters that only say how the visitor arrived. Dropped so the same
 * posting reached from an email, a search result, and a bookmark has one URL.
 * Parameters that identify the job (Greenhouse `gh_jid`, Ashby `ashby_jid`,
 * LinkedIn `currentJobId`) are deliberately not on this list.
 */
const TRACKING_PARAM =
  /^(utm_[a-z_]+|gh_src|lever-source|lever-origin|ref|refid|trk|trackingid|fbclid|gclid|msclkid|mc_cid|mc_eid|_hsenc|_hsmi)$/i;

/**
 * The posting's URL with tracking parameters, the fragment, and a trailing
 * slash removed, and the host lowercased. Null when it isn't an http(s) URL,
 * which also rules out chrome:// and file:// pages.
 */
export function canonicalJobUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
  }
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }
  // URL already lowercases the host; `search` is '' once every param is gone,
  // so no dangling "?" is left behind.
  return url.toString();
}

/**
 * Every form a stored URL for this posting is known to take. Feeds store URLs
 * as they gave them, not canonicalized (USAJOBS rows carry an explicit ":443"),
 * so the lookup by URL tries each form, plus the page's own URL as captured.
 */
export function urlLookupVariants(canonical: string, pageUrl?: string): string[] {
  const variants = new Set<string>([canonical]);
  const url = new URL(canonical);
  const path = url.pathname;
  const slashed = path === '/' || url.search ? null : `${path}/`;
  const defaultPort = url.protocol === 'https:' ? '443' : '80';
  const withPort = (p: string) => `${url.protocol}//${url.hostname}:${defaultPort}${p}${url.search}`;

  if (slashed) variants.add(`${url.protocol}//${url.host}${slashed}${url.search}`);
  if (!url.port) {
    variants.add(withPort(path));
    if (slashed) variants.add(withPort(slashed));
  }
  if (pageUrl?.trim()) variants.add(pageUrl.trim());
  return [...variants];
}

function hostOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

/** `acme-corp` -> `Acme Corp`. */
function titleCaseSlug(slug: string): string {
  return slug
    .split(/[-_\s.]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/** ATS hosts whose first path segment is the employer's slug. */
const SLUG_IN_PATH = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com|breezy\.hr)$/;
/** Hosts that list many employers' jobs; the host says nothing about which. */
const AGGREGATOR =
  /(^|\.)(linkedin\.com|indeed\.com|glassdoor\.com|ziprecruiter\.com|usajobs\.gov|monster\.com|dice\.com|simplyhired\.com|wellfound\.com|builtin\.com|handshake\.com|joinhandshake\.com|google\.com)$/;
/**
 * Job boards' own names. A board's og:site_name ("USAJOBS", "LinkedIn") reads
 * like an employer to `interpretPage`, and it is never the one hiring.
 */
const BOARD_NAME =
  /^(usajobs|linkedin|indeed(\.com)?|glassdoor|ziprecruiter|monster|dice|simplyhired|wellfound|built ?in|handshake|greenhouse|lever|ashby|workday|smartrecruiters|workable|icims|google)$/i;

function notABoard(name: string | null | undefined): string | null {
  const s = name?.trim();
  return s && !BOARD_NAME.test(s) ? s : null;
}

/** Subdomain labels that name the careers site rather than the employer. */
const GENERIC_LABEL = /^(www|jobs|careers|career|apply|boards|job-boards|hire|recruiting|talent|work)$/;

/**
 * The employer as the URL implies it, when the page itself doesn't say:
 * `jobs.lever.co/acme/...` and `acme.wd5.myworkdayjobs.com` both mean Acme,
 * `careers.acme.com` means Acme. Null on job boards that host many employers.
 */
export function companyFromUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (AGGREGATOR.test(host)) return null;

  if (SLUG_IN_PATH.test(host)) {
    const slug = url.pathname.split('/').find(Boolean);
    return slug && !/^(jobs?|embed|v\d+)$/i.test(slug) ? titleCaseSlug(slug) : null;
  }
  if (host.endsWith('.myworkdayjobs.com') || host.endsWith('.icims.com')) {
    const label = host.split('.')[0];
    return GENERIC_LABEL.test(label) ? null : titleCaseSlug(label.replace(/^careers-/, ''));
  }

  // The label before the public suffix: careers.acme.com -> acme,
  // jobs.acme.co.uk -> acme. Good enough for a fallback name.
  const labels = host.split('.').filter((l) => !GENERIC_LABEL.test(l));
  const suffixLength = /\.(co|com|org|net|gov|ac)\.[a-z]{2}$/.test(host) ? 2 : 1;
  const name = labels[labels.length - suffixLength - 1];
  return name ? titleCaseSlug(name) : null;
}

// ---------------------------------------------------------------- mapping

/** Fields the LLM may supply for a page without structured data. */
export interface RefinedFields {
  title: string | null;
  company: string | null;
  location: string | null;
}

export type CaptureFailure =
  | { ok: false; reason: 'bad_url'; message: string }
  | { ok: false; reason: 'no_title'; message: string }
  | { ok: false; reason: 'no_company'; message: string };

export type CaptureResult =
  | {
      ok: true;
      job: IngestedJob;
      /**
       * Whether the page reads as a single posting. The capture still
       * succeeds either way; the caller decides whether to ask the user.
       */
      looksLikeJob: boolean;
      /** Where the fields came from, for logging and the popup. */
      extraction: 'ats' | 'structured' | 'page' | 'page+llm';
    }
  | CaptureFailure;

function isoDate(value: string | null): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

const pick = (...values: (string | null | undefined)[]): string | null => {
  for (const v of values) {
    const s = v?.trim();
    if (s) return s;
  }
  return null;
};

/**
 * Pure: a read page (plus any LLM refinement) to an IngestedJob. Normalized
 * exactly as the feed adapters normalize, so the fingerprint and the matcher
 * see a captured job the same way they see an ingested one.
 */
export function pageToIngestedJob(
  page: PageJob,
  refined: RefinedFields | null = null,
): { ok: true; job: IngestedJob } | CaptureFailure {
  const url = canonicalJobUrl(page.url);
  if (!url) return { ok: false, reason: 'bad_url', message: 'Only web pages (http or https) can be saved.' };

  const title = pick(refined?.title, page.title);
  if (!title) {
    return { ok: false, reason: 'no_title', message: "Couldn't find a job title on this page." };
  }
  const company = pick(notABoard(refined?.company), notABoard(page.company), companyFromUrl(url));
  if (!company) {
    return { ok: false, reason: 'no_company', message: "Couldn't tell which company this job is at." };
  }
  const location = pick(refined?.location, page.location);

  const normalized = normalizeText(page.description);
  const description = truncateDescription(stripBoilerplate(normalized));
  const salary = extractSalaryFromDescription(normalized);

  return {
    ok: true,
    job: {
      source_type: 'extension',
      source_name: hostOf(url),
      external_id: url,
      title,
      company,
      location,
      remote_mode: inferRemoteModeFrom({ location, title, description }),
      salary_min: salary?.min ?? null,
      salary_max: salary?.max ?? null,
      salary_currency: salary?.currency ?? null,
      salary_period: salary?.period ?? 'year',
      description,
      url,
      posted_at: isoDate(page.datePosted),
    },
  };
}

// ---------------------------------------------------------------- llm

const refinedSchema = z.object({
  is_job_posting: z.boolean(),
  title: z.string().nullable(),
  company: z.string().nullable(),
  location: z.string().nullable(),
});

const REFINE_SYSTEM = `You read a web page a job seeker saved and pull out the job it describes.

Return:
- is_job_posting: true only if the page is one specific job opening (not a search results list, a company homepage, or an article).
- title: the job title exactly as the posting names it, without the company or location.
- company: the employer that is hiring. Not the job board or applicant tracking system hosting the page (LinkedIn, Indeed, Greenhouse, Lever, Workday).
- location: where the job is, as the posting states it (city and region, or "Remote"). Null if not stated.

Use null for anything the page does not state. Do not guess.`;

/** Enough to find the title, employer and location on any posting. */
const REFINE_TEXT_CHARS = 4000;

async function refineFromPage(raw: RawPage, page: PageJob) {
  return structured({
    schema: refinedSchema,
    system: REFINE_SYSTEM,
    prompt: [
      `URL: ${raw.url}`,
      `Tab title: ${raw.docTitle}`,
      raw.ogSiteName ? `Site name: ${raw.ogSiteName}` : null,
      raw.h1 ? `Main heading: ${raw.h1}` : null,
      '',
      page.description.slice(0, REFINE_TEXT_CHARS),
    ]
      .filter((line) => line !== null)
      .join('\n'),
    maxTokens: 300,
    label: 'ext-capture',
  });
}

/**
 * The raw page to an IngestedJob.
 *
 * A posting on a known ATS (capture-resolvers/) is read from that ATS's API
 * first, whatever the page looked like; any failure there falls through to the
 * page. `claimLlm` is only called for a page without structured data, so an
 * API or JSON-LD capture never touches the caller's budget. It resolves true
 * when a call was granted. When it isn't, or the call fails, the page-text
 * reading stands.
 */
export async function captureJob(
  raw: RawPage,
  claimLlm: () => Promise<boolean>,
  fetchImpl: FetchLike = fetch,
): Promise<CaptureResult> {
  const resolved = await resolveKnownAts(raw.url, fetchImpl);
  if (resolved) {
    const mapped = pageToIngestedJob(resolved.page);
    if (mapped.ok) return { ...mapped, looksLikeJob: true, extraction: 'ats' };
  }

  const page = interpretPage(raw);

  if (page.source === 'structured') {
    const mapped = pageToIngestedJob(page);
    return mapped.ok ? { ...mapped, looksLikeJob: true, extraction: 'structured' } : mapped;
  }

  const refined = (await claimLlm()) ? await refineFromPage(raw, page) : null;
  const mapped = pageToIngestedJob(page, refined);
  if (!mapped.ok) return mapped;
  return {
    ...mapped,
    looksLikeJob: refined ? refined.is_job_posting : page.looksLikeJob,
    extraction: refined ? 'page+llm' : 'page',
  };
}
