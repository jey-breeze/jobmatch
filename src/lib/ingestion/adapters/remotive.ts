import type { IngestedJob, JobSourceAdapter, SourceConfigField } from '@/lib/types';
import { inferRemoteModeFrom, normalizeText, parseSalary, truncateDescription, stripBoilerplate } from '../normalize';

/**
 * GET https://remotive.com/api/remote-jobs?limit={limit}[&search={query}]
 * Verified live 2026-07-31: top-level shape is
 *   { "job-count": n, "jobs": [ { id, url, title, company_name, category,
 *     tags, job_type, publication_date, candidate_required_location,
 *     salary, description } ] }
 * Remotive is a remote-only board by construction.
 */

interface RemotiveJob {
  id: number;
  url?: string;
  title?: string;
  company_name?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
}

interface RemotiveResponse {
  jobs?: RemotiveJob[];
}

const configFields: SourceConfigField[] = [
  {
    key: 'query',
    label: 'Search query',
    placeholder: 'e.g. backend engineer',
    help: 'Optional keyword filter, passed through to Remotive\'s search parameter.',
    required: false,
  },
];

export const remotiveAdapter: JobSourceAdapter = {
  type: 'remotive',
  label: 'Remotive',
  description: 'Curated remote job board covering software, marketing, design and more. No API key required.',
  keyless: true,
  configFields,
  async fetchJobs(config, ctx): Promise<IngestedJob[]> {
    const params = new URLSearchParams();
    params.set('limit', String(ctx.limit));
    const query = config.query?.trim();
    if (query) params.set('search', query);

    const res = await ctx.fetch(`https://remotive.com/api/remote-jobs?${params.toString()}`);
    if (!res.ok) {
      throw new Error(`Remotive: request failed with status ${res.status}`);
    }

    const data = (await res.json()) as RemotiveResponse;
    if (!Array.isArray(data.jobs)) {
      throw new Error('Remotive: malformed response, expected .jobs[]');
    }

    const sinceMs = ctx.since ? new Date(ctx.since).getTime() : null;
    const jobs: IngestedJob[] = [];

    for (const item of data.jobs) {
      if (!item || typeof item !== 'object') continue;
      const title = item.title?.trim() ?? '';
      const company = item.company_name?.trim() ?? '';
      const url = item.url?.trim() ?? '';
      if (!title || !company || !url) continue;

      const postedAt = item.publication_date ? new Date(item.publication_date).toISOString() : null;
      if (sinceMs != null && postedAt) {
        const postedMs = new Date(postedAt).getTime();
        if (!Number.isNaN(postedMs) && postedMs < sinceMs) continue;
      }

      const location = item.candidate_required_location?.trim() || null;
      const description = truncateDescription(stripBoilerplate(normalizeText(item.description ?? '')));
      const inferredRemote = inferRemoteModeFrom({ location, title, description });
      const { min: salary_min, max: salary_max, currency: salary_currency, period: salary_period } = parseSalary(item.salary ?? null);

      jobs.push({
        source_type: 'remotive',
        source_name: 'Remotive',
        external_id: String(item.id),
        title,
        company,
        location,
        // Remotive lists remote-only jobs; fall back to that when the text
        // itself doesn't clearly say hybrid/onsite (e.g. "Remote - hybrid ok").
        remote_mode: inferredRemote ?? 'remote',
        salary_min,
        salary_max,
        salary_currency,
      salary_period,
        description,
        url,
        posted_at: postedAt,
        raw: item,
      });

      if (jobs.length >= ctx.limit) break;
    }

    return jobs;
  },
};
