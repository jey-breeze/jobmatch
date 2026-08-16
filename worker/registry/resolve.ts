/**
 * Board validation (INGESTION-BUILD-SPEC §5c). A Common-Crawl slug may point at a
 * dead board, so probe the ATS API before ingesting. Mirrors the endpoints the
 * adapters use.
 */

import type { PoliteFetcher } from '../fetch';
import type { DiscoverablePlatform } from './discover';

const PROBE: Record<DiscoverablePlatform, (slug: string) => string> = {
  greenhouse: (s) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(s)}`,
  lever: (s) => `https://api.lever.co/v0/postings/${encodeURIComponent(s)}?mode=json&limit=1`,
  ashby: (s) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(s)}`,
};

export interface BoardValidation {
  valid: boolean;
  /** Rough count of open roles when the probe exposes it (feeds §4c incoherence). */
  openRoleCount: number | null;
}

/** Returns whether the board resolves, and an open-role count when available. */
export async function validateBoard(
  fetcher: PoliteFetcher,
  platform: DiscoverablePlatform,
  slug: string,
): Promise<BoardValidation> {
  let res: Response;
  try {
    res = await fetcher.fetch(PROBE[platform](slug));
  } catch {
    return { valid: false, openRoleCount: null };
  }
  if (!res.ok) return { valid: false, openRoleCount: null };

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { valid: false, openRoleCount: null };
  }

  // Shape differs per platform; count jobs where cheap.
  if (platform === 'lever') {
    return Array.isArray(body)
      ? { valid: true, openRoleCount: body.length }
      : { valid: false, openRoleCount: null };
  }
  // greenhouse: { jobs: [...] } ; ashby: { jobs: [...] }
  const jobs = (body as { jobs?: unknown }).jobs;
  if (Array.isArray(jobs)) return { valid: true, openRoleCount: jobs.length };
  // A 200 with an unexpected shape still means the board exists.
  return { valid: true, openRoleCount: null };
}
