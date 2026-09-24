import type { IngestedJob, JobSourceAdapter, SourceConfigField } from '@/lib/types';
import { FetchError, UnreadableBoardError } from '@/lib/types';
import {
  extractSalaryFromDescription,
  inferRemoteModeFrom,
  normalizeText,
  truncateDescription,
  stripBoilerplate,
} from '../normalize';

/**
 * GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true
 * Verified live 2026-07-31 against boards-api.greenhouse.io/v1/boards/stripe/jobs:
 *   { "jobs": [ { id, title, absolute_url, location: { name }, content,
 *     company_name, first_published, updated_at } ], "meta": { total } }
 * `content` is HTML-escaped — the tags themselves come through as entities
 * (e.g. "&lt;h2&gt;"), so normalizeText's double-decode is required, not
 * just tag-stripping.
 */

interface GreenhouseJob {
  id: number;
  title?: string;
  absolute_url?: string;
  company_name?: string;
  location?: { name?: string };
  content?: string;
  first_published?: string;
  updated_at?: string;
}

interface GreenhouseResponse {
  jobs?: GreenhouseJob[];
}

const configFields: SourceConfigField[] = [
  {
    key: 'board_token',
    label: 'Greenhouse board token',
    placeholder: 'e.g. stripe',
    help: 'The slug from the company\'s Greenhouse board URL: boards.greenhouse.io/<token>.',
    required: true,
  },
];

export const greenhouseAdapter: JobSourceAdapter = {
  type: 'greenhouse',
  label: 'Greenhouse',
  description: 'Direct-from-company listings hosted on Greenhouse. Add one source per company board token.',
  keyless: true,
  listsWholeBoard: true,
  configFields,
  async fetchJobs(config, ctx): Promise<IngestedJob[]> {
    const boardToken = config.board_token?.trim();
    if (!boardToken) {
      throw new Error('Greenhouse: missing required config value "board_token"');
    }

    const res = await ctx.fetch(
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs?content=true`,
    );
    if (!res.ok) {
      throw new FetchError(`Greenhouse: request failed with status ${res.status} for board "${boardToken}"`, res.status);
    }

    const data = (await res.json()) as GreenhouseResponse;
    if (!Array.isArray(data.jobs)) {
      throw new UnreadableBoardError('Greenhouse: malformed response, expected .jobs[]');
    }

    // The whole board arrives in one response, so every posting it lists is
    // returned: the runner inserts up to its per-source cap and marks the rest
    // seen, which keeps them open (AdapterContext).
    const jobs: IngestedJob[] = [];

    for (const item of data.jobs) {
      if (!item || typeof item !== 'object') continue;
      const title = item.title?.trim() ?? '';
      const url = item.absolute_url?.trim() ?? '';
      if (!title || !url) continue;

      const company = item.company_name?.trim() || boardToken;

      const postedAt = item.first_published
        ? new Date(item.first_published).toISOString()
        : item.updated_at
          ? new Date(item.updated_at).toISOString()
          : null;

      const location = item.location?.name?.trim() || null;
      const normalizedContent = normalizeText(item.content ?? '');
      const description = truncateDescription(stripBoilerplate(normalizedContent));
      const inferredRemote = inferRemoteModeFrom({ location, title, description });

      // Greenhouse's API exposes no structured compensation field; many
      // postings state one anyway (pay-transparency-law boilerplate) inside
      // the description text, so try to recover it from there.
      const salary = extractSalaryFromDescription(normalizedContent);

      jobs.push({
        source_type: 'greenhouse',
        source_name: `Greenhouse: ${boardToken}`,
        external_id: String(item.id),
        title,
        company,
        location,
        remote_mode: inferredRemote,
        salary_min: salary?.min ?? null,
        salary_max: salary?.max ?? null,
        salary_currency: salary?.currency ?? null,
        salary_period: salary?.period ?? 'year',
        description,
        url,
        posted_at: postedAt,
        raw: item,
      });
    }

    return jobs;
  },
};
