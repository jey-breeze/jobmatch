import type { IngestedJob, JobSourceAdapter, SourceConfigField } from '@/lib/types';
import { inferRemoteModeFrom, normalizeText, parseSalaryFigures, truncateDescription, stripBoilerplate } from '../normalize';

/**
 * GET https://api.adzuna.com/v1/api/jobs/{country}/search/1
 *   ?app_id=...&app_key=...&results_per_page={limit}&what={query}
 * NOT verified live — Adzuna requires a registered app_id/app_key pair,
 * which this environment doesn't have. Mapping below follows Adzuna's
 * published API docs (https://developer.adzuna.com/docs). Country defaults
 * to "us" (an Adzuna-supported two-letter country code) when unset.
 */

interface AdzunaResult {
  id?: string;
  title?: string;
  company?: { display_name?: string };
  location?: { display_name?: string };
  description?: string;
  redirect_url?: string;
  created?: string;
  salary_min?: number;
  salary_max?: number;
}

interface AdzunaResponse {
  results?: AdzunaResult[];
}

const COUNTRY_CURRENCY: Record<string, string> = {
  us: 'USD',
  gb: 'GBP',
  ca: 'CAD',
  au: 'AUD',
  de: 'EUR',
  fr: 'EUR',
  nl: 'EUR',
  at: 'EUR',
  it: 'EUR',
  es: 'EUR',
  nz: 'NZD',
  sg: 'SGD',
  in: 'INR',
};

const configFields: SourceConfigField[] = [
  {
    key: 'app_id',
    label: 'Adzuna app ID',
    help: 'From your Adzuna developer account (developer.adzuna.com).',
    required: true,
  },
  {
    key: 'app_key',
    label: 'Adzuna app key',
    required: true,
    secret: true,
  },
  {
    key: 'query',
    label: 'Search query',
    placeholder: 'e.g. product manager',
    required: false,
  },
  {
    key: 'country',
    label: 'Country code',
    placeholder: 'us',
    help: 'Two-letter Adzuna country code. Defaults to "us".',
    required: false,
  },
];

export const adzunaAdapter: JobSourceAdapter = {
  type: 'adzuna',
  label: 'Adzuna',
  description: 'Job search aggregator with broad country coverage. Requires a free Adzuna API app id/key.',
  keyless: false,
  configFields,
  async fetchJobs(config, ctx): Promise<IngestedJob[]> {
    const appId = config.app_id?.trim();
    const appKey = config.app_key?.trim();
    if (!appId) throw new Error('Adzuna: missing required config value "app_id"');
    if (!appKey) throw new Error('Adzuna: missing required config value "app_key"');

    const country = config.country?.trim().toLowerCase() || 'us';
    const params = new URLSearchParams();
    params.set('app_id', appId);
    params.set('app_key', appKey);
    params.set('results_per_page', String(ctx.limit));
    const query = config.query?.trim();
    if (query) params.set('what', query);

    const res = await ctx.fetch(
      `https://api.adzuna.com/v1/api/jobs/${encodeURIComponent(country)}/search/1?${params.toString()}`,
    );
    if (!res.ok) {
      throw new Error(`Adzuna: request failed with status ${res.status}`);
    }

    const data = (await res.json()) as AdzunaResponse;
    if (!Array.isArray(data.results)) {
      throw new Error('Adzuna: malformed response, expected .results[]');
    }

    const sinceMs = ctx.since ? new Date(ctx.since).getTime() : null;
    const jobs: IngestedJob[] = [];

    for (const item of data.results) {
      if (!item || typeof item !== 'object') continue;
      const title = item.title?.trim() ?? '';
      const company = item.company?.display_name?.trim() ?? '';
      const url = item.redirect_url?.trim() ?? '';
      if (!title || !company || !url) continue;

      const postedAt = item.created ? new Date(item.created).toISOString() : null;
      if (sinceMs != null && postedAt) {
        const postedMs = new Date(postedAt).getTime();
        if (!Number.isNaN(postedMs) && postedMs < sinceMs) continue;
      }

      const location = item.location?.display_name?.trim() || null;
      const description = truncateDescription(stripBoilerplate(normalizeText(item.description ?? '')));
      const inferredRemote = inferRemoteModeFrom({ location, title, description });

      const { min: salary_min, max: salary_max, currency: salary_currency, period: salary_period } = parseSalaryFigures(
        item.salary_min ?? null,
        item.salary_max ?? null,
        'year',
        COUNTRY_CURRENCY[country] ?? null,
      );

      jobs.push({
        source_type: 'adzuna',
        source_name: 'Adzuna',
        external_id: item.id ?? null,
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
