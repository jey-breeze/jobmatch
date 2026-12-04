import * as z from 'zod/mini';
import { htmlToText, MAX_DESCRIPTION_CHARS, type PageJob } from '@/lib/ext/page-job';
import { isSafeSegment, sameSiteUrl, type CaptureResolver } from './resolver';

/**
 * Greenhouse-hosted boards: `job-boards.greenhouse.io/<board>/jobs/<id>` (and
 * the older `boards.greenhouse.io`), plus the embed form
 * `boards.greenhouse.io/embed/job_app?for=<board>&token=<id>`. The new
 * job-boards pages carry no JSON-LD, so without this they take the page-text
 * path and its LLM call.
 *
 * Resolves through the same public Job Board API the Greenhouse feed adapter
 * uses, verified live 2026-09-23:
 *   GET https://boards-api.greenhouse.io/v1/boards/<board>/jobs/<id>
 *   { title, company_name, location: { name }, content (HTML-escaped),
 *     absolute_url, first_published, updated_at }   (404 when closed)
 * Fields map exactly as the adapter maps them, so a captured job and the same
 * job ingested from the board look alike. A board embedded on an employer's
 * own site (`?gh_jid=` on the page) is read through its embed frame, whose
 * address names the board and the posting (claimedUrl in index.ts).
 */

const HOST = /^(job-boards|boards)\.greenhouse\.io$/;

const responseSchema = z.object({
  title: z.string(),
  company_name: z.nullish(z.string()),
  location: z.nullish(z.object({ name: z.nullish(z.string()) })),
  content: z.nullish(z.string()),
  absolute_url: z.nullish(z.string()),
  first_published: z.nullish(z.string()),
  updated_at: z.nullish(z.string()),
});

function targetOf(url: URL): { board: string; id: string } | null {
  if (url.protocol !== 'https:' || !HOST.test(url.hostname)) return null;
  const segments = url.pathname.split('/').filter(Boolean);

  if (segments[0] === 'embed') {
    const board = url.searchParams.get('for') ?? undefined;
    const id = url.searchParams.get('token') ?? undefined;
    return isSafeSegment(board) && id && /^\d+$/.test(id) ? { board, id } : null;
  }
  const [board, jobs, id] = segments;
  return jobs === 'jobs' && isSafeSegment(board) && id && /^\d+$/.test(id) ? { board, id } : null;
}

export const greenhouseResolver: CaptureResolver = {
  name: 'greenhouse',

  requestFor(url) {
    const target = targetOf(url);
    return target ? `https://boards-api.greenhouse.io/v1/boards/${target.board}/jobs/${target.id}` : null;
  },

  parse(body, url) {
    const target = targetOf(url);
    const parsed = responseSchema.safeParse(body);
    if (!target || !parsed.success) return null;
    const job = parsed.data;
    const title = job.title.trim();
    if (!title) return null;

    const description = job.content ? htmlToText(job.content) : '';
    return {
      // absolute_url is what ingestion stores, including boards shown on the
      // employer's own careers page, so the URL lookup finds the ingested row.
      url: sameSiteUrl(job.absolute_url, url, () => true),
      title,
      company: job.company_name?.trim() || target.board,
      location: job.location?.name?.trim() || null,
      description:
        description.length > MAX_DESCRIPTION_CHARS ? `${description.slice(0, MAX_DESCRIPTION_CHARS)}…` : description,
      datePosted: job.first_published ?? job.updated_at ?? null,
      employmentType: null,
      source: 'structured',
      looksLikeJob: true,
    } satisfies PageJob;
  },
};
