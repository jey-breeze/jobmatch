import type { FeedItem } from '@/lib/types';
import type { FeedQuery } from './query';

/**
 * The three feed filters, as pills. Each states its value and its options each
 * carry a live result count. Source and Country were dropped in the redesign.
 *
 * Pay leads because ~40% of rows post no pay at all, so "Posted only" is a
 * first-class option, not an afterthought. Score bands start at 60 — below that
 * basically nothing is worth applying to, and 60 is the "Good" band floor, so
 * the filter lines up with the row pills. There is no 90+ band: the scoring max
 * is 89, so it could only ever show zero.
 */
export type FilterKey = 'pay' | 'remote' | 'score';

export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterDef {
  key: FilterKey;
  /** The pill's label prefix, e.g. "Pay". */
  label: string;
  /** The word shown after the prefix when nothing is set, e.g. "Any". */
  anyLabel: string;
  options: FilterOption[];
  /** The query field this filter reads and writes. */
  field: keyof FeedQuery;
}

export const FILTER_DEFS: FilterDef[] = [
  {
    key: 'pay',
    label: 'Pay',
    anyLabel: 'Any',
    field: 'pay',
    options: [
      { value: '', label: 'Any' },
      { value: 'posted', label: 'Posted only' },
      { value: '100000', label: '$100k+' },
      { value: '150000', label: '$150k+' },
      { value: '200000', label: '$200k+' },
    ],
  },
  {
    key: 'remote',
    label: 'Remote',
    anyLabel: 'Any',
    field: 'remote',
    options: [
      { value: '', label: 'Any' },
      { value: 'remote', label: 'Remote' },
      { value: 'hybrid', label: 'Hybrid' },
      { value: 'onsite', label: 'Onsite' },
    ],
  },
  {
    key: 'score',
    label: 'Score',
    anyLabel: 'Any',
    field: 'minScore',
    options: [
      { value: '', label: 'Any' },
      { value: '60', label: '60+' },
      { value: '70', label: '70+' },
      { value: '80', label: '80+' },
    ],
  },
];

/** The current value of a filter, as a string, from the query. */
export function filterValue(query: FeedQuery, key: FilterKey): string {
  if (key === 'pay') return query.pay;
  if (key === 'remote') return query.remote;
  return query.minScore > 0 ? String(query.minScore) : '';
}

/** Whether one item passes one filter set to `value`. Empty value = no filter. */
export function itemPassesFilter(item: FeedItem, key: FilterKey, value: string): boolean {
  if (!value) return true;
  if (key === 'remote') return item.remote_mode === value;
  if (key === 'score') return item.score >= Number(value);
  // pay
  if (value === 'posted') return item.salary_min != null || item.salary_max != null;
  const offered = item.salary_max ?? item.salary_min ?? -1;
  return offered >= Number(value);
}

/** Whether an item matches the free-text search (title or company). */
export function itemPassesSearch(item: FeedItem, q: string): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  return item.title.toLowerCase().includes(needle) || item.company.toLowerCase().includes(needle);
}

/** Every active filter's value, keyed. */
function activeValues(query: FeedQuery): Record<FilterKey, string> {
  return {
    pay: filterValue(query, 'pay'),
    remote: filterValue(query, 'remote'),
    score: filterValue(query, 'score'),
  };
}

/**
 * Applies search + all active filters, optionally skipping one filter key.
 * Skipping one is how a filter's own option counts are computed: each option's
 * count is "how many rows would remain if I picked this", holding the OTHER
 * filters fixed.
 */
export function applyFilters(
  items: FeedItem[],
  query: FeedQuery,
  except?: FilterKey,
): FeedItem[] {
  const values = activeValues(query);
  return items.filter((item) => {
    if (!itemPassesSearch(item, query.q)) return false;
    for (const key of ['pay', 'remote', 'score'] as FilterKey[]) {
      if (key === except) continue;
      if (!itemPassesFilter(item, key, values[key])) return false;
    }
    return true;
  });
}

/**
 * Result count for every option of every filter, each computed against the
 * other active filters. Cheap: the whole tab is already in memory.
 */
export function facetCounts(
  items: FeedItem[],
  query: FeedQuery,
): Record<FilterKey, Record<string, number>> {
  const out = {} as Record<FilterKey, Record<string, number>>;
  for (const def of FILTER_DEFS) {
    const base = applyFilters(items, query, def.key);
    const counts: Record<string, number> = {};
    for (const opt of def.options) {
      counts[opt.value] = base.filter((it) => itemPassesFilter(it, def.key, opt.value)).length;
    }
    out[def.key] = counts;
  }
  return out;
}

/**
 * For the zero-results state: which single active filter, if removed, would
 * bring back the most rows. Returns each removable filter with the count it
 * would restore, most first. Only filters that are actually set appear.
 */
export function removableFilters(
  items: FeedItem[],
  query: FeedQuery,
): { key: FilterKey; label: string; value: string; restored: number }[] {
  const values = activeValues(query);
  const out: { key: FilterKey; label: string; value: string; restored: number }[] = [];
  for (const def of FILTER_DEFS) {
    const v = values[def.key];
    if (!v) continue;
    const withoutThis = applyFilters(items, query, def.key).length;
    const optLabel = def.options.find((o) => o.value === v)?.label ?? v;
    out.push({ key: def.key, label: `${def.label}: ${optLabel}`, value: v, restored: withoutThis });
  }
  return out.sort((a, b) => b.restored - a.restored);
}
