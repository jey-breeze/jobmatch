import type { Database } from '@/lib/db';
import type { FeedItem, FeedStatus, MatchResult } from '@/lib/types';

type JobFeedRow = Database['public']['Views']['job_feed']['Row'];

/**
 * The feed list query selects every column EXCEPT the two heavy ones —
 * `description` and `signals` — because the list never renders them and they
 * dominate the payload. The detail pane fetches them lazily per open job
 * (see `getJobDetail`), so `mapFeedRow` fills them with placeholders here.
 */
export type FeedListRow = Omit<JobFeedRow, 'description' | 'signals'>;

const EMPTY_SIGNALS: MatchResult['signals'] = {
  features: {
    title_match: 0,
    seniority_match: 0,
    experience_match: 0,
    education_match: 0,
    industry_match: 0,
    location_match: 0,
    remote_match: 0,
    salary_match: 0,
    company_size_match: 0,
    skills_match: 0,
    requirements_match: 0,
    recency: 0,
  },
  explanations: [],
  dealbreakers_hit: [],
  learned_blend: 0,
  heuristic_score: 0,
};

/**
 * The `job_feed` view types every column as nullable (it's a view over a
 * join), but a row only ever exists once a job has been scored — job_id,
 * title, url, score and status are always populated in practice. This
 * normalizes the row into the strict `FeedItem` shape, or returns null for a
 * row that is somehow missing its required fields (defensive, shouldn't happen).
 */
export function mapFeedRow(row: FeedListRow): FeedItem | null {
  if (!row.job_id || !row.title || !row.company || !row.url || row.score == null) {
    return null;
  }

  return {
    job_id: row.job_id,
    title: row.title,
    company: row.company,
    location: row.location,
    remote_mode: row.remote_mode,
    salary_min: row.salary_min,
    salary_max: row.salary_max,
    salary_currency: row.salary_currency,
    salary_period: row.salary_period ?? 'year',
    // `description` and `signals` are not in the list query — the detail pane
    // fetches them on open. These placeholders keep the FeedItem shape intact.
    description: null,
    url: row.url,
    source_type: row.source_type ?? 'remotive',
    source_name: row.source_name,
    posted_at: row.posted_at,
    first_seen_at: row.first_seen_at ?? new Date(0).toISOString(),
    score: row.score,
    reasoning: row.reasoning,
    signals: EMPTY_SIGNALS,
    scored_by: row.scored_by ?? 'heuristic',
    scored_at: row.scored_at ?? new Date(0).toISOString(),
    status: (row.status as FeedStatus | null) ?? 'pending',
    company_id: row.company_id ?? null,
  };
}
