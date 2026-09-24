import type { IngestedJob, JobSourceAdapter, RemoteMode, SourceConfigField } from '@/lib/types';
import { FetchError, UnreadableBoardError } from '@/lib/types';
import {
  extractSalaryFromDescription,
  inferRemoteModeFrom,
  normalizeText,
  truncateDescription,
  stripBoilerplate,
} from '../normalize';

/**
 * GET https://api.lever.co/v0/postings/{company}?mode=json
 * Verified live 2026-07-31 against api.lever.co/v0/postings/palantir: a bare
 * array of postings, each with { id, text, hostedUrl, applyUrl, createdAt
 * (epoch ms), categories: { location, team, commitment, allLocations },
 * workplaceType ("remote"|"hybrid"|"onsite", lowercase), descriptionPlain }.
 * `text` is the job title in Lever's schema.
 */

interface LeverPosting {
  id?: string;
  text?: string;
  hostedUrl?: string;
  applyUrl?: string;
  createdAt?: number;
  categories?: { location?: string };
  workplaceType?: string;
  descriptionPlain?: string;
  description?: string;
}

const configFields: SourceConfigField[] = [
  {
    key: 'company',
    label: 'Lever company slug',
    placeholder: 'e.g. palantir',
    help: 'The slug from the company\'s Lever board URL: jobs.lever.co/<slug>.',
    required: true,
  },
  {
    key: 'company_name',
    label: 'Display name',
    placeholder: 'e.g. Palantir',
    help: 'Optional. Lever\'s API returns no company name, so without this the slug is title-cased.',
    required: false,
  },
];

/** `acme-corp` -> `Acme Corp`. Lever's API exposes no company display name. */
function titleCaseSlug(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

const KNOWN_WORKPLACE_TYPES: ReadonlySet<string> = new Set(['remote', 'hybrid', 'onsite']);

export const leverAdapter: JobSourceAdapter = {
  type: 'lever',
  label: 'Lever',
  description: 'Direct-from-company listings hosted on Lever. Add one source per company slug.',
  keyless: true,
  listsWholeBoard: true,
  configFields,
  async fetchJobs(config, ctx): Promise<IngestedJob[]> {
    const company = config.company?.trim();
    if (!company) {
      throw new Error('Lever: missing required config value "company"');
    }
    // The company name is shown on every job card and feeds the learning
    // layer's `company:` token, so a raw slug would be visible and would split
    // affinity across "palantir" and "Palantir".
    const displayName = config.company_name?.trim() || titleCaseSlug(company);

    const res = await ctx.fetch(`https://api.lever.co/v0/postings/${encodeURIComponent(company)}?mode=json`);
    if (!res.ok) {
      throw new FetchError(`Lever: request failed with status ${res.status} for company "${company}"`, res.status);
    }

    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) {
      throw new UnreadableBoardError('Lever: malformed response, expected a top-level array');
    }

    // The whole board arrives in one response, so every posting it lists is
    // returned: the runner inserts up to its per-source cap and marks the rest
    // seen, which keeps them open (AdapterContext).
    const jobs: IngestedJob[] = [];

    for (const item of data as LeverPosting[]) {
      if (!item || typeof item !== 'object') continue;
      const title = item.text?.trim() ?? '';
      const url = item.hostedUrl?.trim() ?? '';
      if (!title || !url) continue;

      const postedAt = typeof item.createdAt === 'number' ? new Date(item.createdAt).toISOString() : null;

      const location = item.categories?.location?.trim() || null;
      const normalizedContent = normalizeText(item.descriptionPlain ?? item.description ?? '');
      const description = truncateDescription(stripBoilerplate(normalizedContent));
      const inferredRemote = inferRemoteModeFrom({ location, title, description });

      // Lever's public API exposes no structured compensation field at all;
      // try to recover a stated range from the description text.
      const salary = extractSalaryFromDescription(normalizedContent);

      const workplaceKey = item.workplaceType?.toLowerCase().trim();
      const remoteMode: RemoteMode | null =
        workplaceKey && KNOWN_WORKPLACE_TYPES.has(workplaceKey)
          ? (workplaceKey as RemoteMode)
          : inferredRemote;

      jobs.push({
        source_type: 'lever',
        source_name: `Lever: ${displayName}`,
        external_id: item.id ?? null,
        title,
        company: displayName,
        location,
        remote_mode: remoteMode,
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
