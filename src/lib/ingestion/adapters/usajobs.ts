import type { IngestedJob, JobSourceAdapter, SourceConfigField } from '@/lib/types';
import { inferRemoteModeFrom, normalizeText, parseSalaryFigures, truncateDescription, stripBoilerplate } from '../normalize';
import type { SalaryUnit } from '../normalize';

/**
 * GET https://data.usajobs.gov/api/search?Keyword={query}&ResultsPerPage={n}&Page={p}
 *   headers: Host: data.usajobs.gov, User-Agent: {email}, Authorization-Key: {api_key}
 * NOT verified live — USAJOBS requires a registered API key tied to an
 * email address, which this environment doesn't have. Mapping below follows
 * the published USAJOBS Search API docs
 * (https://developer.usajobs.gov/api-reference/get-api-search).
 *
 * A single keyword search on USAJOBS returns far more than one page, so this
 * adapter paginates: it requests `page_size` results per call (up to the API's
 * 500 max) and walks `Page` 1, 2, 3… until it has collected `max_results` for
 * the run or a short page signals the end. Both are per-source config; if unset,
 * `max_results` falls back to the runner's per-source limit, so an existing
 * source's volume is unchanged until it opts in. A hard ceiling caps a single
 * run — federal descriptions are long, and the database has limited headroom
 * (see docs/ROADMAP.md), so raise it deliberately.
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

/** USAJOBS accepts at most 500 results per request. */
const MAX_PAGE_SIZE = 500;
const DEFAULT_PAGE_SIZE = 100;
/** Per-run ceiling on total jobs, to protect the database from a runaway pull. */
const HARD_MAX_RESULTS = 500;
/** Safety bound on page walks (with a `since` filter many pages may be skips). */
const MAX_PAGES = 25;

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
  {
    key: 'page_size',
    label: 'Results per request',
    help: `How many results to fetch per API call (1–${MAX_PAGE_SIZE}). Default ${DEFAULT_PAGE_SIZE}. Larger means fewer requests.`,
    required: false,
  },
  {
    key: 'max_results',
    label: 'Max jobs per run',
    help: `Total to pull each run across pages (up to ${HARD_MAX_RESULTS}). Higher pulls more of the board but adds storage. Blank follows the system per-source limit.`,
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

/** Parse a positive integer from config, or the fallback when absent/invalid. */
function intConfig(raw: string | undefined, fallback: number): number {
  const n = raw?.trim() ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Map one search result to an IngestedJob, or null if unusable / too old. */
function mapItem(wrapper: UsaJobsSearchResultItem | undefined, sinceMs: number | null): IngestedJob | null {
  const item = wrapper?.MatchedObjectDescriptor;
  if (!item) return null;

  const title = item.PositionTitle?.trim() ?? '';
  const company = item.OrganizationName?.trim() ?? '';
  const url = (item.PositionURI || item.ApplyURI?.[0])?.trim() ?? '';
  if (!title || !company || !url) return null;

  const postedAt = item.PublicationStartDate ? new Date(item.PublicationStartDate).toISOString() : null;
  if (sinceMs != null && postedAt) {
    const postedMs = new Date(postedAt).getTime();
    if (!Number.isNaN(postedMs) && postedMs < sinceMs) return null;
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

  return {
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
  };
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

    const query = config.query?.trim();
    const target = Math.min(HARD_MAX_RESULTS, intConfig(config.max_results, ctx.limit));
    const pageSize = Math.min(MAX_PAGE_SIZE, target, intConfig(config.page_size, DEFAULT_PAGE_SIZE));

    const sinceMs = ctx.since ? new Date(ctx.since).getTime() : null;
    const jobs: IngestedJob[] = [];

    for (let page = 1; page <= MAX_PAGES && jobs.length < target; page++) {
      const params = new URLSearchParams();
      if (query) params.set('Keyword', query);
      params.set('ResultsPerPage', String(pageSize));
      params.set('Page', String(page));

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

      for (const wrapper of items) {
        const job = mapItem(wrapper, sinceMs);
        if (job) jobs.push(job);
        if (jobs.length >= target) break;
      }

      // A short page means there are no more results to walk.
      if (items.length < pageSize) break;
    }

    return jobs;
  },
};
