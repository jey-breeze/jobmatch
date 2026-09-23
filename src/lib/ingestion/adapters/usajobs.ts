import type { IngestedJob, JobSourceAdapter, SourceConfigField } from '@/lib/types';
import { inferRemoteModeFrom, normalizeText, parseSalaryFigures, truncateDescription, stripBoilerplate } from '../normalize';
import type { SalaryUnit } from '../normalize';

/**
 * GET https://data.usajobs.gov/api/search?Keyword={query}&ResultsPerPage={limit}
 *   headers: Host: data.usajobs.gov, User-Agent: {email}, Authorization-Key: {api_key}
 * NOT verified live — USAJOBS requires a registered API key tied to an
 * email address, which this environment doesn't have. Mapping below follows
 * the published USAJOBS Search API docs
 * (https://developer.usajobs.gov/api-reference/get-api-search).
 */

interface UsaJobsRemuneration {
  MinimumRange?: string;
  MaximumRange?: string;
  RateIntervalCode?: string;
}

interface UsaJobsPosition {
  PositionID?: string;
  PositionTitle?: string;
  OrganizationName?: string;
  PositionLocationDisplay?: string;
  PositionURI?: string;
  ApplyURI?: string[];
  PublicationStartDate?: string;
  UserArea?: { Details?: { JobSummary?: string } };
  PositionRemuneration?: UsaJobsRemuneration[];
}

interface UsaJobsSearchResultItem {
  MatchedObjectDescriptor?: UsaJobsPosition;
}

interface UsaJobsResponse {
  SearchResult?: { SearchResultItems?: UsaJobsSearchResultItem[] };
}

const configFields: SourceConfigField[] = [
  {
    key: 'api_key',
    label: 'USAJOBS API key',
    help: 'Optional here — leave blank to use the USAJOBS_API_KEY environment variable (preferred, keeps the key out of the database).',
    required: false,
    secret: true,
  },
  {
    key: 'email',
    label: 'Registered email',
    help: 'Optional here — leave blank to use USAJOBS_EMAIL. Must match the email the API key was issued to.',
    required: false,
  },
  {
    key: 'query',
    label: 'Search keyword',
    placeholder: 'e.g. data scientist',
    required: false,
  },
];

function intervalToUnit(code: string | undefined): SalaryUnit {
  switch (code) {
    case 'Per Hour':
      return 'hour';
    case 'Per Week':
      return 'week';
    case 'Per Month':
      return 'month';
    case 'Per Day':
      return 'day';
    case 'Per Year':
    default:
      return 'year';
  }
}

function numberOrNull(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number.parseFloat(value.replace(/,/g, ''));
  return Number.isNaN(parsed) ? null : parsed;
}

export const usajobsAdapter: JobSourceAdapter = {
  type: 'usajobs',
  label: 'USAJOBS',
  description: 'Official U.S. federal government job listings. Requires a free USAJOBS API key.',
  keyless: false,
  configFields,
  async fetchJobs(config, ctx): Promise<IngestedJob[]> {
    // Prefer server environment variables so the key never sits in the
    // job_sources table, where the client can read its own rows via RLS.
    // A per-source config value still wins if one was set deliberately.
    const apiKey = config.api_key?.trim() || process.env.USAJOBS_API_KEY?.trim();
    const email = config.email?.trim() || process.env.USAJOBS_EMAIL?.trim();
    if (!apiKey) throw new Error('USAJobs: no API key — set USAJOBS_API_KEY in the environment');
    if (!email) throw new Error('USAJobs: no registered email — set USAJOBS_EMAIL in the environment');

    const params = new URLSearchParams();
    const query = config.query?.trim();
    if (query) params.set('Keyword', query);
    params.set('ResultsPerPage', String(ctx.limit));

    const res = await ctx.fetch(`https://data.usajobs.gov/api/search?${params.toString()}`, {
      headers: {
        Host: 'data.usajobs.gov',
        'User-Agent': email,
        'Authorization-Key': apiKey,
      },
    });
    if (!res.ok) {
      throw new Error(`USAJobs: request failed with status ${res.status}`);
    }

    const data = (await res.json()) as UsaJobsResponse;
    const items = data.SearchResult?.SearchResultItems;
    if (!Array.isArray(items)) {
      throw new Error('USAJobs: malformed response, expected .SearchResult.SearchResultItems[]');
    }

    const sinceMs = ctx.since ? new Date(ctx.since).getTime() : null;
    const jobs: IngestedJob[] = [];

    for (const wrapper of items) {
      const item = wrapper?.MatchedObjectDescriptor;
      if (!item) continue;
      const title = item.PositionTitle?.trim() ?? '';
      const company = item.OrganizationName?.trim() ?? '';
      const url = (item.PositionURI || item.ApplyURI?.[0])?.trim() ?? '';
      if (!title || !company || !url) continue;

      const postedAt = item.PublicationStartDate ? new Date(item.PublicationStartDate).toISOString() : null;
      if (sinceMs != null && postedAt) {
        const postedMs = new Date(postedAt).getTime();
        if (!Number.isNaN(postedMs) && postedMs < sinceMs) continue;
      }

      const location = item.PositionLocationDisplay?.trim() || null;
      const description = truncateDescription(stripBoilerplate(normalizeText(item.UserArea?.Details?.JobSummary ?? '')));
      const inferredRemote = inferRemoteModeFrom({ location, title, description });

      const remuneration = item.PositionRemuneration?.[0];
      const { min: salary_min, max: salary_max, currency: salary_currency, period: salary_period } = remuneration
        ? parseSalaryFigures(
            numberOrNull(remuneration.MinimumRange),
            numberOrNull(remuneration.MaximumRange),
            intervalToUnit(remuneration.RateIntervalCode),
            'USD',
          )
        : { min: null, max: null, currency: null };

      jobs.push({
        source_type: 'usajobs',
        source_name: 'USAJOBS',
        external_id: item.PositionID ?? null,
        title,
        company,
        location,
        remote_mode: inferredRemote,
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
