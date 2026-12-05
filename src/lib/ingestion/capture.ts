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
import { interpretPage, MAX_MAIN_TEXT_CHARS, type PageJob, type RawPage } from '@/lib/ext/page-job';
import type { CaptureEdits } from '@/lib/ext/protocol';
import { claimedUrl, resolveKnownAts, type FetchLike } from './capture-resolvers';
import { parseSalaryInput } from './normalize';
import { pageToIngestedJob, type CaptureFailure, type CaptureResult } from './page-to-job';
import type { IngestedJob } from '@/lib/types';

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
 * What the person corrected or typed in the panel before saving: the title,
 * employer and location. Each one given wins over anything read from the page,
 * an ATS or the LLM. An empty location means the person cleared it. Also how a
 * job added by hand arrives: a page built from the form, with every field here.
 */
export const captureEditsSchema = z.object({
  title: z.string().trim().max(300).optional(),
  company: z.string().trim().max(300).optional(),
  location: z.string().trim().max(300).nullable().optional(),
  description: z.string().trim().max(MAX_MAIN_TEXT_CHARS).optional(),
  salary: z.string().trim().max(100).optional(),
}) satisfies z.ZodType<CaptureEdits>;
export type { CaptureEdits };

/** Whether the person supplied anything at all. */
export function hasEdits(edits: CaptureEdits | null | undefined): edits is CaptureEdits {
  return Boolean(
    edits && (edits.title || edits.company || edits.location !== undefined || edits.description || edits.salary),
  );
}

/**
 * The person's typed pay over whatever the description stated. A salary that
 * reads as no pay at all is refused, so the panel can say so rather than save
 * a job with the pay silently dropped.
 */
function withSalary<T extends { ok: true; job: IngestedJob }>(
  mapped: T,
  edits: CaptureEdits | null | undefined,
): T | CaptureFailure {
  if (!edits?.salary) return mapped;
  const pay = parseSalaryInput(edits.salary);
  if (!pay) {
    return {
      ok: false,
      reason: 'bad_salary',
      message: 'Weavio couldn’t read that salary. Try a figure or a range, like $120,000 – $150,000 or $40/hr.',
    };
  }
  return {
    ...mapped,
    job: { ...mapped.job, salary_min: pay.min, salary_max: pay.max, salary_currency: pay.currency, salary_period: pay.period },
  };
}

/** The page reading with the person's corrections on top. */
function withEdits(page: PageJob, edits: CaptureEdits | null | undefined): PageJob {
  if (!hasEdits(edits)) return page;
  return {
    ...page,
    title: edits.title || page.title,
    company: edits.company || page.company,
    location: edits.location === undefined ? page.location : edits.location || null,
    description: edits.description || page.description,
  };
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
 *
 * `edits` (the person's own title, employer and location) win over every
 * reading. When they name both the title and the employer, no LLM call is
 * made: the person has said what the job is.
 */
export async function captureJob(
  raw: RawPage,
  claimLlm: () => Promise<boolean>,
  fetchImpl: FetchLike = fetch,
  edits: CaptureEdits | null = null,
): Promise<CaptureResult> {
  const edited = hasEdits(edits);
  const named = Boolean(edits?.title && edits?.company);

  // The page's own address, or an embedded job-system frame's (a Greenhouse
  // board on the employer's site), when a resolver claims one.
  const atsUrl = claimedUrl(raw.url, raw.frames);
  const resolved = atsUrl ? await resolveKnownAts(atsUrl, fetchImpl) : null;
  if (resolved) {
    let page = withEdits(resolved.page, edits);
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
    if (mapped.ok) return withSalary({ ...mapped, looksLikeJob: true, extraction: 'ats' as const }, edits);
  }

  const page = withEdits(interpretPage(raw), edits);

  if (page.source === 'structured' || named) {
    const mapped = pageToIngestedJob(page);
    if (!mapped.ok) return mapped;
    return withSalary(
      {
        ...mapped,
        looksLikeJob: page.looksLikeJob || edited,
        extraction: page.source === 'structured' ? ('structured' as const) : ('page' as const),
      },
      edits,
    );
  }

  const refined = (await claimLlm()) ? await refineFromPage(raw, page) : null;
  // The person's fields over the LLM's, the LLM's over the page's.
  const fields = refined
    ? {
        title: edits?.title || refined.title,
        company: edits?.company || refined.company,
        location: edits?.location === undefined ? refined.location : edits.location || null,
      }
    : null;
  const mapped = pageToIngestedJob(page, fields);
  if (!mapped.ok) return mapped;
  return withSalary(
    {
      ...mapped,
      looksLikeJob: edited || (refined ? refined.is_job_posting : page.looksLikeJob),
      extraction: refined ? ('page+llm' as const) : ('page' as const),
    },
    edits,
  );
}
