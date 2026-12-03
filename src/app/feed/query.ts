import { JOB_FIELDS, type FeedStatus, type JobField } from '@/lib/types';

/**
 * Four tabs. Approve was retired — a saved role is one you approve of, and a
 * second "keep" verb only confused people. The five legacy `approve` rows in
 * the append-only log are mapped to `save` by the job_feed view, so Saved
 * collects `save` alone.
 */
export type FeedTab = 'inbox' | 'saved' | 'applied' | 'denied';

export const FEED_TABS: { key: FeedTab; label: string; statuses: FeedStatus[] }[] = [
  { key: 'inbox', label: 'Inbox', statuses: ['pending'] },
  { key: 'saved', label: 'Saved', statuses: ['save'] },
  { key: 'applied', label: 'Applied', statuses: ['applied'] },
  { key: 'denied', label: 'Denied', statuses: ['deny'] },
];

/** The decision statuses a tab collects. */
export function statusesForTab(tab: FeedTab): FeedStatus[] {
  return FEED_TABS.find((t) => t.key === tab)?.statuses ?? ['pending'];
}

export type FeedSort = 'match' | 'newest' | 'pay';

/**
 * Which locations the inbox shows: the user's chosen places (and remote, when
 * they accept it), or every location. `?where=all` is the switch.
 */
export type FeedWhere = 'mine' | 'all';

/** Posted windows the filter offers, in days (`?posted=7`). */
export const POSTED_DAYS = ['1', '3', '7', '14', '30'] as const;

function isPostedDays(value: string): value is (typeof POSTED_DAYS)[number] {
  return (POSTED_DAYS as readonly string[]).includes(value);
}

/**
 * `?field=marketing,sales` as a list: known fields only, each once, in the
 * order they were picked, so the pill names the first picks first.
 */
export function parseFieldList(raw: string): JobField[] {
  const known = new Set<string>(JOB_FIELDS);
  const picked = raw.split(',').map((v) => v.trim());
  return [...new Set(picked)].filter((v): v is JobField => known.has(v));
}

export interface FeedQuery {
  tab: FeedTab;
  q: string;
  /** Only jobs posted within this many days; '' for any time. */
  posted: '' | (typeof POSTED_DAYS)[number];
  /** Only jobs in these fields (src/lib/jobs/field.ts); empty for every field. */
  field: JobField[];
  minScore: number;
  pay: string;
  remote: string;
  source: string;
  country: string;
  sort: FeedSort;
  where: FeedWhere;
  /** Only jobs at the person's dream companies (`?dream=1`). */
  dream: boolean;
  page: number;
}

export const DEFAULT_FEED_QUERY: FeedQuery = {
  tab: 'inbox',
  q: '',
  posted: '',
  field: [],
  minScore: 0,
  pay: '',
  remote: '',
  source: '',
  country: '',
  sort: 'match',
  where: 'mine',
  dream: false,
  page: 1,
};

function isFeedTab(value: string): value is FeedTab {
  return FEED_TABS.some((t) => t.key === value);
}

function isFeedSort(value: string): value is FeedSort {
  return value === 'match' || value === 'newest' || value === 'pay';
}

/** Parses the raw Next.js searchParams object into a typed, defaulted query. */
export function parseFeedQuery(
  raw: Record<string, string | string[] | undefined>,
): FeedQuery {
  const one = (v: string | string[] | undefined): string =>
    Array.isArray(v) ? (v[0] ?? '') : (v ?? '');

  const tabRaw = one(raw.tab);
  const tab = isFeedTab(tabRaw) ? tabRaw : DEFAULT_FEED_QUERY.tab;

  const sortRaw = one(raw.sort);
  const sort = isFeedSort(sortRaw) ? sortRaw : DEFAULT_FEED_QUERY.sort;

  const minScoreRaw = Number.parseInt(one(raw.minScore), 10);
  const minScore = Number.isFinite(minScoreRaw) ? Math.max(0, Math.min(100, minScoreRaw)) : 0;

  const pageRaw = Number.parseInt(one(raw.page), 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : 1;

  const postedRaw = one(raw.posted);

  return {
    tab,
    q: one(raw.q).trim(),
    posted: isPostedDays(postedRaw) ? postedRaw : '',
    field: parseFieldList(one(raw.field)),
    minScore,
    pay: one(raw.pay),
    remote: one(raw.remote),
    source: one(raw.source),
    country: one(raw.country),
    sort,
    where: one(raw.where) === 'all' ? 'all' : 'mine',
    dream: one(raw.dream) === '1',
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
  if (next.posted) params.set('posted', next.posted);
  if (next.field.length > 0) params.set('field', next.field.join(','));
  if (next.minScore > 0) params.set('minScore', String(next.minScore));
  if (next.pay) params.set('pay', next.pay);
  if (next.remote) params.set('remote', next.remote);
  if (next.source) params.set('source', next.source);
  if (next.country) params.set('country', next.country);
  if (next.sort !== DEFAULT_FEED_QUERY.sort) params.set('sort', next.sort);
  if (next.where !== DEFAULT_FEED_QUERY.where) params.set('where', next.where);
  if (next.dream) params.set('dream', '1');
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
  if (query.posted !== '') active.push('posted');
  if (query.field.length > 0) active.push('field');
  if (query.minScore > 0) active.push('minScore');
  if (query.pay !== '') active.push('pay');
  if (query.remote !== '') active.push('remote');
  if (query.source !== '') active.push('source');
  if (query.country !== '') active.push('country');
  if (query.dream) active.push('dream');
  return active;
}
