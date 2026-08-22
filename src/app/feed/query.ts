import type { FeedStatus } from '@/lib/types';

export interface FeedQuery {
  tab: FeedStatus;
  q: string;
  minScore: number;
  remote: string;
  source: string;
  country: string;
  page: number;
}

export const DEFAULT_FEED_QUERY: FeedQuery = {
  tab: 'pending',
  q: '',
  minScore: 0,
  remote: '',
  source: '',
  country: '',
  page: 1,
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

  const pageRaw = Number.parseInt(one(raw.page), 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : 1;

  return {
    tab,
    q: one(raw.q).trim(),
    minScore,
    remote: one(raw.remote),
    source: one(raw.source),
    country: one(raw.country),
    page,
  };
}

/**
 * Builds `/feed?...` preserving the current query except for the given overrides.
 * Any change other than paging itself returns to page 1 — a new tab, search, or
 * filter invalidates the current page number, so keeping it would land the user
 * on a page that may no longer exist for the new result set.
 */
export function feedHref(current: FeedQuery, overrides: Partial<FeedQuery>): string {
  const next = { ...current, ...overrides };
  const onlyPageChanged = Object.keys(overrides).every((k) => k === 'page');
  if (!onlyPageChanged && overrides.page === undefined) {
    next.page = 1;
  }

  const params = new URLSearchParams();
  if (next.tab !== DEFAULT_FEED_QUERY.tab) params.set('tab', next.tab);
  if (next.q) params.set('q', next.q);
  if (next.minScore > 0) params.set('minScore', String(next.minScore));
  if (next.remote) params.set('remote', next.remote);
  if (next.source) params.set('source', next.source);
  if (next.country) params.set('country', next.country);
  if (next.page > 1) params.set('page', String(next.page));
  const qs = params.toString();
  return qs ? `/feed?${qs}` : '/feed';
}

/**
 * Which filters are set, by name only.
 *
 * Names, never values: `q` is free text the user typed and can contain a
 * company or a person, and analytics props are the wrong place for it. Whether
 * a filter is used at all is the question worth answering anyway.
 */
export function activeFilterNames(query: FeedQuery): string[] {
  const active: string[] = [];
  if (query.q.trim() !== '') active.push('q');
  if (query.minScore > 0) active.push('minScore');
  if (query.remote !== '') active.push('remote');
  if (query.source !== '') active.push('source');
  if (query.country !== '') active.push('country');
  return active;
}
