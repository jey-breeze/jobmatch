import * as z from 'zod/mini';
import { htmlToText, MAX_DESCRIPTION_CHARS, type PageJob } from '@/lib/ext/page-job';
import { isSafeSegment, sameSiteUrl, type CaptureResolver } from './resolver';

/**
 * Ashby-hosted boards: `jobs.ashbyhq.com/<board>/<job id>`, and the same with
 * `/application`. Ashby's board changes page without reloading, and the page
 * keeps the first posting's JSON-LD in its head, so reading the page could
 * save a different role under this one's link (seen 2026-09-25: Solutions
 * Architect captured as Customer Success Manager). The API names exactly the
 * posting the URL does.
 *
 * Ashby's public posting API has no single-job endpoint, so this reads the
 * board the Ashby feed adapter reads and picks the posting by id:
 *   GET https://api.ashbyhq.com/posting-api/job-board/<board>
 *   { apiVersion, jobs: [{ id, title, location, jobUrl, publishedAt,
 *     descriptionPlain, descriptionHtml, … }] }
 * The payload has no display name for the employer, so the company is the
 * board name, as the adapter's default. A posting the board doesn't list
 * (unlisted, or just closed) falls back to reading the page.
 */

const HOST = 'jobs.ashbyhq.com';
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const responseSchema = z.object({
  jobs: z.array(
    z.object({
      id: z.string(),
      title: z.nullish(z.string()),
      location: z.nullish(z.string()),
      jobUrl: z.nullish(z.string()),
      publishedAt: z.nullish(z.string()),
      descriptionPlain: z.nullish(z.string()),
      descriptionHtml: z.nullish(z.string()),
    }),
  ),
});

function targetOf(url: URL): { board: string; id: string } | null {
  if (url.protocol !== 'https:' || url.hostname !== HOST) return null;
  const [board, id, ...rest] = url.pathname.split('/').filter(Boolean);
  if (!isSafeSegment(board) || !id || !JOB_ID.test(id)) return null;
  if (rest.length > 1 || (rest.length === 1 && rest[0] !== 'application')) return null;
  return { board, id: id.toLowerCase() };
}

export const ashbyResolver: CaptureResolver = {
  name: 'ashby',

  requestFor(url) {
    const target = targetOf(url);
    return target ? `https://api.ashbyhq.com/posting-api/job-board/${target.board}` : null;
  },

  parse(body, url) {
    const target = targetOf(url);
    const parsed = responseSchema.safeParse(body);
    if (!target || !parsed.success) return null;
    const job = parsed.data.jobs.find((j) => j.id.toLowerCase() === target.id);
    const title = job?.title?.trim();
    if (!job || !title) return null;

    const description = job.descriptionPlain?.trim() || (job.descriptionHtml ? htmlToText(job.descriptionHtml) : '');
    return {
      url: sameSiteUrl(job.jobUrl, url, (host) => host === HOST),
      title,
      company: target.board,
      location: job.location?.trim() || null,
      description:
        description.length > MAX_DESCRIPTION_CHARS ? `${description.slice(0, MAX_DESCRIPTION_CHARS)}…` : description,
      datePosted: job.publishedAt ?? null,
      employmentType: null,
      source: 'structured',
      looksLikeJob: true,
    } satisfies PageJob;
  },
};
