import type { FeedStatus } from '@/lib/types';

export interface FeedQuery {
  tab: FeedStatus;
  q: string;
  minScore: number;
  remote: string;
  source: string;
  country: string;
}

export const DEFAULT_FEED_QUERY: FeedQuery = {
  tab: 'pending',
  q: '',
  minScore: 0,
  remote: '',
  source: '',
  country: '',
};

export const FEED_TABS: { key: FeedStatus; label: string }[] = [
  { key: 'pending', label: 'Pending' },
  { key: 'approve', label: 'Approved' },
  { key: 'save', label: 'Saved' },
  { key: 'applied', label: 'Applied' },
  { key: 'deny', label: 'Denied' },
];

function isFeedStatus(value: string): value is FeedStatus {
  return FEED_TABS.some((t) => t.key === value);
}

/** Parses the raw Next.js searchParams object into a typed, defaulted query. */
export function parseFeedQuery(
  raw: Record<string, string | string[] | undefined>,
): FeedQuery {
  const one = (v: string | string[] | undefined): string =>
    Array.isArray(v) ? (v[0] ?? '') : (v ?? '');

  const tabRaw = one(raw.tab);
  const tab = isFeedStatus(tabRaw) ? tabRaw : DEFAULT_FEED_QUERY.tab;

  const minScoreRaw = Number.parseInt(one(raw.minScore), 10);
  const minScore = Number.isFinite(minScoreRaw) ? Math.max(0, Math.min(100, minScoreRaw)) : 0;

  return {
    tab,
    q: one(raw.q).trim(),
    minScore,
    remote: one(raw.remote),
    source: one(raw.source),
    country: one(raw.country),
  };
}

/** Builds `/feed?...` preserving the current query except for the given overrides. */
export function feedHref(current: FeedQuery, overrides: Partial<FeedQuery>): string {
  const next = { ...current, ...overrides };
  const params = new URLSearchParams();
  if (next.tab !== DEFAULT_FEED_QUERY.tab) params.set('tab', next.tab);
  if (next.q) params.set('q', next.q);
  if (next.minScore > 0) params.set('minScore', String(next.minScore));
  if (next.remote) params.set('remote', next.remote);
  if (next.source) params.set('source', next.source);
  if (next.country) params.set('country', next.country);
  const qs = params.toString();
  return qs ? `/feed?${qs}` : '/feed';
}
