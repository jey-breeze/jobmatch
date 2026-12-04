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
 * `interpretPage` on it here, so extraction improves by deploying Weavio rather
 * than by shipping an extension update.
 *
 * LLM use: pages with schema.org JobPosting data are used as is, with no call.
 * Only the page-text path asks Claude for the title, employer and location,
 * and only when the caller's budget grants a call. Without one it falls back to
 * what `interpretPage` read.
 *
 * This module imports the LLM client (server-only); the pure page-to-job
 * mapping is in page-to-job.ts.
 */

import { z } from 'zod';
import { structured } from '@/lib/llm';
import { interpretPage, type PageJob, type RawPage } from '@/lib/ext/page-job';
import { claimedUrl, resolveKnownAts, type FetchLike } from './capture-resolvers';
import { pageToIngestedJob, type CaptureResult } from './page-to-job';

// The pure mapping lives in page-to-job.ts (no server-only imports, so the
// worker can use it); re-exported so capture callers have one import.
export * from './page-to-job';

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
 * API or JSON-LD capture never touches the caller's budget (except an API
 * that names no employer, which asks for the company alone). It resolves true
 * when a call was granted. When it isn't, or the call fails, the page-text
 * reading stands.
 */
export async function captureJob(
  raw: RawPage,
  claimLlm: () => Promise<boolean>,
  fetchImpl: FetchLike = fetch,
): Promise<CaptureResult> {
  // The page's own address, or an embedded job-system frame's (a Greenhouse
  // board on the employer's site), when a resolver claims one.
  const atsUrl = claimedUrl(raw.url, raw.frames);
  const resolved = atsUrl ? await resolveKnownAts(atsUrl, fetchImpl) : null;
  if (resolved) {
    let page = resolved.page;
    // Read through a frame: the person's link is the page they were on, not
    // the frame's internal address, unless the ATS named the posting's own.
    if (atsUrl && atsUrl !== raw.url && page.url === new URL(atsUrl).toString()) page = { ...page, url: raw.url };
    // Some ATS APIs never name the employer (ADP's). Then the page reader is
    // asked for that one field, within the same budget as a page capture.
    if (!page.company) {
      const refined = (await claimLlm()) ? await refineFromPage(raw, page) : null;
      page = { ...page, company: refined?.company ?? interpretPage(raw).company };
    }
    const mapped = pageToIngestedJob(page);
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
