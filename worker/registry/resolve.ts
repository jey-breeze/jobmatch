/**
 * Board validation (INGESTION-BUILD-SPEC §5c). A Common-Crawl slug may point at a
 * dead board, so probe the ATS API before ingesting. Mirrors the endpoints the
 * adapters use.
 */

import { workdaySiteFromSlug } from '@/lib/ingestion/board-url';
import type { PoliteFetcher } from '../fetch';
import type { DiscoverablePlatform } from './discover';

type Probe = { url: string; init?: RequestInit } | null;

const PROBE: Record<DiscoverablePlatform, (slug: string) => Probe> = {
  greenhouse: (s) => ({ url: `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(s)}` }),
  lever: (s) => ({ url: `https://api.lever.co/v0/postings/${encodeURIComponent(s)}?mode=json&limit=1` }),
  ashby: (s) => ({ url: `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(s)}` }),
  // Slug is `tenant/wdN/site` (board-url.ts). The search API is POST-only; one
  // result is enough to prove the site exists and read its `total`.
  workday: (s) => {
    const site = workdaySiteFromSlug(s);
    if (!site) return null;
    return {
      url: `https://${site.tenant}.${site.wd}.myworkdayjobs.com/wday/cxs/${site.tenant}/${site.site}/jobs`,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ limit: 1, offset: 0, searchText: '', appliedFacets: {} }),
      },
    };
  },
};

/**
 * Three-state validation outcome, distinguishing a confirmed miss from an
 * ambiguous/transient failure. Collapsing these into a single boolean makes a
 * throttled-but-real board indistinguishable from one that never existed —
 * see the callers in ./candidates.ts for why that distinction matters.
 */
export type ValidationOutcome = 'valid' | 'not_found' | 'transient_error';

export interface BoardValidation {
  outcome: ValidationOutcome;
  /** Rough count of open roles when the probe exposes it (feeds §4c incoherence). */
  openRoleCount: number | null;
}

/** Returns whether the board resolves, and an open-role count when available. */
export async function validateBoard(
  fetcher: PoliteFetcher,
  platform: DiscoverablePlatform,
  slug: string,
): Promise<BoardValidation> {
  const probe = PROBE[platform](slug);
  // A slug that can't even form a request names no board.
  if (!probe) return { outcome: 'not_found', openRoleCount: null };

  let res: Response;
  try {
    res = await fetcher.fetch(probe.url, probe.init);
  } catch {
    // Network error, after PoliteFetcher's own internal retries are
    // exhausted — ambiguous, not a confirmed miss.
    return { outcome: 'transient_error', openRoleCount: null };
  }

  if (res.status === 404) {
    // Only a clean 404 is a confident "this doesn't exist".
    return { outcome: 'not_found', openRoleCount: null };
  }
  if (platform === 'workday' && res.status === 422) {
    // Workday's answer for a tenant that isn't on that wdN host (verified
    // live against a made-up tenant): as confident a miss as a 404.
    return { outcome: 'not_found', openRoleCount: null };
  }
  if (!res.ok) {
    // 429, 5xx, 401, 403, etc. — ambiguous, not a confirmed miss.
    return { outcome: 'transient_error', openRoleCount: null };
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    // Malformed body on an ok response — ambiguous, not a confirmed miss.
    return { outcome: 'transient_error', openRoleCount: null };
  }

  // Shape differs per platform; count jobs where cheap.
  if (platform === 'lever') {
    // A 200 with an unexpected shape still means the board exists.
    return Array.isArray(body)
      ? { outcome: 'valid', openRoleCount: body.length }
      : { outcome: 'valid', openRoleCount: null };
  }
  if (platform === 'workday') {
    const total = (body as { total?: unknown }).total;
    return { outcome: 'valid', openRoleCount: typeof total === 'number' ? total : null };
  }
  // greenhouse: { jobs: [...] } ; ashby: { jobs: [...] }
  const jobs = (body as { jobs?: unknown }).jobs;
  if (Array.isArray(jobs)) return { outcome: 'valid', openRoleCount: jobs.length };
  // A 200 with an unexpected shape still means the board exists.
  return { outcome: 'valid', openRoleCount: null };
}
