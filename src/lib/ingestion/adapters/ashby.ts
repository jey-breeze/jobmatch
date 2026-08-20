import type { IngestedJob, JobSourceAdapter, RemoteMode, SourceConfigField } from '@/lib/types';
import {
  extractSalaryFromDescription,
  inferRemoteModeFrom,
  normalizeText,
  parseSalaryFigures,
  truncateDescription,
  stripBoilerplate,
} from '../normalize';
import type { SalaryUnit } from '../normalize';

/**
 * GET https://api.ashbyhq.com/posting-api/job-board/{board_name}?includeCompensation=true
 * Verified live 2026-07-31 against api.ashbyhq.com/posting-api/job-board/ramp:
 * top level is only { apiVersion, jobs: [...] } — there is no organization
 * display name anywhere in the payload, so `config.company_name` (with a
 * fallback to the board slug) fills that gap; see the config field below.
 * Each job has { id, title, department, team, location, employmentType,
 * jobUrl, applyUrl, publishedAt, isRemote, workplaceType
 * ("Remote"|"Hybrid"|"Onsite", capitalized), descriptionHtml, compensation:
 * { summaryComponents: [{ compensationType, interval, currencyCode,
 * minValue, maxValue }] } }.
 */

interface AshbyCompensationComponent {
  compensationType?: string;
  interval?: string;
  currencyCode?: string | null;
  minValue?: number | null;
  maxValue?: number | null;
}

interface AshbyJob {
  id?: string;
  title?: string;
  location?: string;
  jobUrl?: string;
  applyUrl?: string;
  publishedAt?: string;
  isRemote?: boolean;
  workplaceType?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  compensation?: { summaryComponents?: AshbyCompensationComponent[] };
}

interface AshbyResponse {
  jobs?: AshbyJob[];
}

const configFields: SourceConfigField[] = [
  {
    key: 'board_name',
    label: 'Ashby job board name',
    placeholder: 'e.g. ramp',
    help: 'The slug from the company\'s Ashby URL: jobs.ashbyhq.com/<board_name>.',
    required: true,
  },
  {
    key: 'company_name',
    label: 'Company display name',
    placeholder: 'e.g. Ramp',
    help: "Ashby's public API doesn't return a company name — set this so listings show one. Defaults to the board name.",
    required: false,
  },
];

const WORKPLACE_MAP: Record<string, RemoteMode> = {
  remote: 'remote',
  hybrid: 'hybrid',
  onsite: 'onsite',
};

function intervalToUnit(interval: string | undefined): SalaryUnit {
  switch (interval) {
    case '1 HOUR':
      return 'hour';
    case '1 WEEK':
      return 'week';
    case '1 MONTH':
      return 'month';
    case '1 YEAR':
    default:
      return 'year';
  }
}

export const ashbyAdapter: JobSourceAdapter = {
  type: 'ashby',
  label: 'Ashby',
  description: 'Direct-from-company listings hosted on Ashby. Add one source per job board name.',
  keyless: true,
  configFields,
  async fetchJobs(config, ctx): Promise<IngestedJob[]> {
    const boardName = config.board_name?.trim();
    if (!boardName) {
      throw new Error('Ashby: missing required config value "board_name"');
    }
    const companyName = config.company_name?.trim() || boardName;

    const res = await ctx.fetch(
      `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(boardName)}?includeCompensation=true`,
    );
    if (!res.ok) {
      throw new Error(`Ashby: request failed with status ${res.status} for board "${boardName}"`);
    }

    const data = (await res.json()) as AshbyResponse;
    if (!Array.isArray(data.jobs)) {
      throw new Error('Ashby: malformed response, expected .jobs[]');
    }

    const sinceMs = ctx.since ? new Date(ctx.since).getTime() : null;
    const jobs: IngestedJob[] = [];

    for (const item of data.jobs) {
      if (!item || typeof item !== 'object') continue;
      const title = item.title?.trim() ?? '';
      const url = (item.jobUrl || item.applyUrl)?.trim() ?? '';
      if (!title || !url) continue;

      const postedAt = item.publishedAt ? new Date(item.publishedAt).toISOString() : null;
      if (sinceMs != null && postedAt) {
        const postedMs = new Date(postedAt).getTime();
        if (!Number.isNaN(postedMs) && postedMs < sinceMs) continue;
      }

      const location = item.location?.trim() || null;
      const normalizedContent = normalizeText(item.descriptionPlain ?? item.descriptionHtml ?? '');
      const description = truncateDescription(stripBoilerplate(normalizedContent));
      const inferredRemote = inferRemoteModeFrom({ location, title, description });

      const workplaceKey = item.workplaceType?.toLowerCase().trim();
      const remoteMode: RemoteMode | null =
        (workplaceKey && WORKPLACE_MAP[workplaceKey]) ||
        (item.isRemote ? 'remote' : inferredRemote);

      const salaryComponent = item.compensation?.summaryComponents?.find(
        (component) => component.compensationType === 'Salary',
      );
      // Prefer Ashby's structured compensation field; many companies leave it
      // blank even though the schema supports it, so fall back to whatever
      // the description text states.
      const { min: salary_min, max: salary_max, currency: salary_currency, period: salary_period } = salaryComponent
        ? parseSalaryFigures(
            salaryComponent.minValue ?? null,
            salaryComponent.maxValue ?? null,
            intervalToUnit(salaryComponent.interval),
            salaryComponent.currencyCode ?? null,
          )
        : (extractSalaryFromDescription(normalizedContent) ?? { min: null, max: null, currency: null });

      jobs.push({
        source_type: 'ashby',
        source_name: `Ashby: ${boardName}`,
        external_id: item.id ?? null,
        title,
        company: companyName,
        location,
        remote_mode: remoteMode,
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
