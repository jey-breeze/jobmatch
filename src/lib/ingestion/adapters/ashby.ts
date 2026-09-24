import type { IngestedJob, JobSourceAdapter, RemoteMode, SourceConfigField } from '@/lib/types';
import { FetchError, UnreadableBoardError } from '@/lib/types';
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

/**
 * Ashby's interval string to our unit.
 *
 * Returns null for anything unrecognised rather than defaulting to 'year'.
 * The default was silently wrong: Ashby sends `NONE` (seen live on equity
 * components, and on salary components that omit it), and every one of those
 * became an annual figure. That is how 31 postings ended up recorded as paying
 * $20 to $150 a YEAR — real hourly rates, stored as salaries, ranking against
 * a six-figure target as though they paid twenty dollars.
 */
function intervalToUnit(interval: string | undefined): SalaryUnit | null {
  switch (interval) {
    case '1 HOUR':
      return 'hour';
    case '1 DAY':
      return 'day';
    case '1 WEEK':
      return 'week';
    case '1 MONTH':
      return 'month';
    case '1 YEAR':
      return 'year';
    default:
      return null;
  }
}

/**
 * The unit to use when Ashby did not give a usable one.
 *
 * Magnitude is the only evidence left, and it is decisive at the extremes: no
 * annual salary is $20, and no hourly rate is $200,000. Between 7 and 200 the
 * figure is read as hourly; anything below 7 is not a wage at any interval and
 * is rejected upstream. Mirrors the same window `parseSalaryText` uses, so a
 * structured figure and a parsed one reach the same conclusion.
 */
function inferUnitFromMagnitude(min: number | null, max: number | null): SalaryUnit | null {
  const values = [min, max].filter((v): v is number => v != null && v > 0);
  if (values.length === 0) return null;
  const hi = Math.max(...values);
  const lo = Math.min(...values);
  if (hi <= 200 && lo >= 7) return 'hour';
  if (hi > 200) return 'year';
  return null; // below 7 — not a wage; let the caller drop it
}

export const ashbyAdapter: JobSourceAdapter = {
  type: 'ashby',
  label: 'Ashby',
  description: 'Direct-from-company listings hosted on Ashby. Add one source per job board name.',
  keyless: true,
  listsWholeBoard: true,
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
      throw new FetchError(`Ashby: request failed with status ${res.status} for board "${boardName}"`, res.status);
    }

    const data = (await res.json()) as AshbyResponse;
    if (!Array.isArray(data.jobs)) {
      throw new UnreadableBoardError('Ashby: malformed response, expected .jobs[]');
    }

    // The whole board arrives in one response, so every posting it lists is
    // returned: the runner inserts up to its per-source cap and marks the rest
    // seen, which keeps them open (AdapterContext).
    const jobs: IngestedJob[] = [];

    for (const item of data.jobs) {
      if (!item || typeof item !== 'object') continue;
      const title = item.title?.trim() ?? '';
      const url = (item.jobUrl || item.applyUrl)?.trim() ?? '';
      if (!title || !url) continue;

      const postedAt = item.publishedAt ? new Date(item.publishedAt).toISOString() : null;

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
            intervalToUnit(salaryComponent.interval) ??
              inferUnitFromMagnitude(
                salaryComponent.minValue ?? null,
                salaryComponent.maxValue ?? null,
              ) ??
              // Neither stated nor inferable: 1–2 "per year" figures reached
              // the table this way. An absent salary beats a fictional one.
              'year',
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
    }

    return jobs;
  },
};
