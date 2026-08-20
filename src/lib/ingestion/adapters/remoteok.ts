import type { IngestedJob, JobSourceAdapter, SourceConfigField } from '@/lib/types';
import { inferRemoteModeFrom, normalizeText, parseSalaryFigures, truncateDescription, stripBoilerplate } from '../normalize';

/**
 * GET https://remoteok.com/api
 * Verified live 2026-07-31: requires a User-Agent header or the request
 * 403s. Response is a bare array whose FIRST element is a legal-notice
 * object ({ legal, last_updated }) with no `position`/`company` fields — it
 * must be skipped, not treated as a job.
 */

interface RemoteOkJob {
  id?: string;
  company?: string;
  position?: string;
  url?: string;
  apply_url?: string;
  date?: string;
  location?: string;
  salary_min?: number;
  salary_max?: number;
  description?: string;
}

const configFields: SourceConfigField[] = [];

export const remoteokAdapter: JobSourceAdapter = {
  type: 'remoteok',
  label: 'RemoteOK',
  description: 'Large aggregator of remote jobs across engineering, design, marketing and more. No API key required.',
  keyless: true,
  configFields,
  async fetchJobs(_config, ctx): Promise<IngestedJob[]> {
    const res = await ctx.fetch('https://remoteok.com/api', {
      headers: { 'User-Agent': 'JobMatch/1.0 (job ingestion; +https://jobmatch.app)' },
    });
    if (!res.ok) {
      throw new Error(`RemoteOK: request failed with status ${res.status}`);
    }

    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) {
      throw new Error('RemoteOK: malformed response, expected a top-level array');
    }

    // data[0] is a legal notice, not a job — skip it.
    const items = data.slice(1) as RemoteOkJob[];

    const sinceMs = ctx.since ? new Date(ctx.since).getTime() : null;
    const jobs: IngestedJob[] = [];

    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const title = item.position?.trim() ?? '';
      const company = item.company?.trim() ?? '';
      const url = (item.url || item.apply_url)?.trim() ?? '';
      if (!title || !company || !url) continue;

      const postedAt = item.date ? new Date(item.date).toISOString() : null;
      if (sinceMs != null && postedAt) {
        const postedMs = new Date(postedAt).getTime();
        if (!Number.isNaN(postedMs) && postedMs < sinceMs) continue;
      }

      const location = item.location?.trim() || null;
      const description = truncateDescription(stripBoilerplate(normalizeText(item.description ?? '')));
      const inferredRemote = inferRemoteModeFrom({ location, title, description });
      // RemoteOK uses 0 to mean "not set", not "free" — parseSalaryFigures
      // already treats <= 0 as unknown so this falls through to nulls.
      const { min: salary_min, max: salary_max, currency: salary_currency, period: salary_period } = parseSalaryFigures(
        item.salary_min ?? null,
        item.salary_max ?? null,
        'year',
        'USD',
      );

      jobs.push({
        source_type: 'remoteok',
        source_name: 'RemoteOK',
        external_id: item.id ? String(item.id) : null,
        title,
        company,
        location,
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
