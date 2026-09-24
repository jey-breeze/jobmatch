import { z } from 'zod';
import type { IngestedJob, JobSourceAdapter, SourceConfigField } from '@/lib/types';
import { workdaySiteFromUrl } from '../board-url';
import { workdayResolver } from '../capture-resolvers/workday';
import { pageToIngestedJob } from '../page-to-job';

/**
 * Workday careers sites (`<tenant>.wd<N>.myworkdayjobs.com/<site>`), through
 * Workday's public job-search API. Verified live 2026-09-23 (NVIDIA,
 * Salesforce, Target, Adobe):
 *
 *   POST /wday/cxs/<tenant>/<site>/jobs  { limit, offset, searchText, appliedFacets }
 *     -> { total (first page only), jobPostings: [{ title, externalPath,
 *          locationsText, postedOn }] }, newest first with no search text.
 *     `limit` above 20 is a 400. An unknown site is a 404, an unknown tenant
 *     (or the wrong wdN) a 422.
 *   GET  /wday/cxs/<tenant>/<site>/job/<id>   the full posting.
 *
 * The list carries no description, so each posting is one more request; the
 * runner's per-source limit bounds that. Each posting is read by the capture
 * resolver's parser (capture-resolvers/workday.ts), so an ingested Workday job
 * and one captured with the extension come out identical: same brand-name
 * employer (`workdayEmployer`), locations, and `/job/` URL, hence the same
 * fingerprint, and ingest_jobs replaces the private capture with this listing.
 *
 * `ctx.since` is deliberately not used to skip older postings. Staleness
 * (`reconcileOpenJobs`) closes a job no source has reported for a few days, so
 * a source must report every posting it still sees, not only new ones.
 */

/** Workday rejects a larger page. */
const PAGE_SIZE = 20;
/** Workday's search stops at 2,000 results however many a site has. */
const MAX_OFFSET = 2000;

const listSchema = z.object({
  total: z.number().nullish(),
  jobPostings: z.array(z.object({ externalPath: z.string().nullish() })),
});

const configFields: SourceConfigField[] = [
  {
    key: 'site_url',
    label: 'Careers site URL',
    placeholder: 'e.g. https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite',
    help: 'The address of the employer’s Workday job search page. A link to one of its postings works too.',
    required: true,
  },
  {
    key: 'company_name',
    label: 'Display name',
    placeholder: 'e.g. NVIDIA',
    help: 'Optional. Without it, the name comes from the employer Workday reports.',
    required: false,
  },
  {
    key: 'search',
    label: 'Search',
    placeholder: 'e.g. analyst',
    help: 'Optional. Only postings that match this search.',
    required: false,
  },
];

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export const workdayAdapter: JobSourceAdapter = {
  type: 'workday',
  label: 'Workday',
  description: 'Careers sites hosted on Workday (myworkdayjobs.com). Add one source per careers site.',
  keyless: true,
  listsWholeBoard: false,
  configFields,
  async fetchJobs(config, ctx): Promise<IngestedJob[]> {
    const site = workdaySiteFromUrl(config.site_url?.trim() ?? '');
    if (!site) {
      throw new Error(
        'Workday: "site_url" must be a myworkdayjobs.com careers site, e.g. https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite',
      );
    }
    const base = `https://${site.host}`;
    const listUrl = `${base}/wday/cxs/${site.tenant}/${site.site}/jobs`;
    const searchText = config.search?.trim() ?? '';

    // 1. Newest postings first, a page at a time, up to the runner's limit.
    const paths: string[] = [];
    for (let offset = 0; paths.length < ctx.limit && offset < MAX_OFFSET; offset += PAGE_SIZE) {
      const res = await ctx.fetch(listUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ limit: PAGE_SIZE, offset, searchText, appliedFacets: {} }),
      });
      if (res.status === 404) throw new Error(`Workday: no careers site "${site.site}" on ${site.host}`);
      if (res.status === 422) {
        throw new Error(`Workday: ${site.host} did not accept the request; the tenant or its wdN number may be wrong`);
      }
      if (!res.ok) throw new Error(`Workday: job search failed with status ${res.status} for ${site.host}/${site.site}`);

      const parsed = listSchema.safeParse(await readJson(res));
      if (!parsed.success) throw new Error(`Workday: malformed job search response from ${site.host}`);
      const postings = parsed.data.jobPostings;
      for (const p of postings) {
        if (p.externalPath && paths.length < ctx.limit) paths.push(p.externalPath);
      }
      if (postings.length < PAGE_SIZE) break;
    }

    // 2. Each posting in full, read exactly as a capture reads it.
    const jobs: IngestedJob[] = [];
    let failed = 0;
    for (const path of paths) {
      const postingUrl = new URL(`${base}/${site.site}${path.startsWith('/') ? path : `/${path}`}`);
      const request = workdayResolver.requestFor(postingUrl);
      if (!request) {
        failed++;
        continue;
      }
      const res = await ctx.fetch(request, { headers: { Accept: 'application/json' } });
      // A posting withdrawn between the list and the detail call: skip it.
      if (!res.ok) {
        failed++;
        continue;
      }
      const page = workdayResolver.parse(await readJson(res), postingUrl);
      if (!page) {
        failed++;
        continue;
      }
      const company = config.company_name?.trim() || page.company;
      const id = postingUrl.pathname.split('/').filter(Boolean).pop() ?? null;
      const mapped = pageToIngestedJob({ ...page, company }, null, {
        source_type: 'workday',
        source_name: `Workday: ${company ?? site.tenant}`,
        external_id: id,
      });
      if (mapped.ok) jobs.push(mapped.job);
      else failed++;
    }

    if (paths.length > 0 && jobs.length === 0) {
      throw new Error(`Workday: none of ${paths.length} postings on ${site.host}/${site.site} could be read`);
    }
    if (failed > 0) console.warn(`[workday] ${site.host}/${site.site}: skipped ${failed} of ${paths.length} postings`);
    return jobs;
  },
};
