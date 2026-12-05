import type { FeedItem, JobField } from '@/lib/types';
import { JOB_FIELDS } from '@/lib/types';
import { JOB_FIELD_LABELS, jobFieldOf } from '@/lib/jobs/field';
import { parseFieldList, POSTED_DAYS, type FeedQuery } from './query';

/**
 * The feed filters, as pills. Each states its value and its options each
 * carry a live result count. Source and Country were dropped in the redesign.
 *
 * Posted leads because two thirds of open jobs are more than a month old, so
 * it cuts the most. Field is the one multi-select: people often look at two
 * neighboring fields. Pay follows because ~40% of rows post no pay at all, so
 * "Posted only" is a first-class option, not an afterthought. Score bands start
 * at 60 — below that basically nothing is worth applying to, and 60 is the
 * "Good" band floor, so the filter lines up with the row pills. There is no 90+
 * band: the scoring max is 89, so it could only ever show zero.
 */
export type FilterKey = 'posted' | 'field' | 'pay' | 'remote' | 'score';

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
  /**
   * Several options can be on at once. The value is then a comma-separated
   * list, and the first option ('' = any) isn't offered: clearing is.
   */
  multi?: boolean;
}

const POSTED_LABELS: Record<(typeof POSTED_DAYS)[number], string> = {
  '1': 'Past 24 hours',
  '3': 'Past 3 days',
  '7': 'Past week',
  '14': 'Past 2 weeks',
  '30': 'Past month',
};

export const FILTER_DEFS: FilterDef[] = [
  {
    key: 'posted',
    label: 'Posted',
    anyLabel: 'Any time',
    field: 'posted',
    options: [{ value: '', label: 'Any time' }, ...POSTED_DAYS.map((d) => ({ value: d, label: POSTED_LABELS[d] }))],
  },
  {
    key: 'field',
    label: 'Field',
    anyLabel: 'Any',
    field: 'field',
    multi: true,
    options: [{ value: '', label: 'Any' }, ...JOB_FIELDS.map((f) => ({ value: f, label: JOB_FIELD_LABELS[f] }))],
  },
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

const FILTER_KEYS = FILTER_DEFS.map((d) => d.key);

/** The current value of a filter, as a string, from the query. */
export function filterValue(query: FeedQuery, key: FilterKey): string {
  if (key === 'posted') return query.posted;
  if (key === 'field') return query.field.join(',');
  if (key === 'pay') return query.pay;
  if (key === 'remote') return query.remote;
  return query.minScore > 0 ? String(query.minScore) : '';
}

/** The query change that sets one filter to `value` ('' clears it). */
export function filterPatch(key: FilterKey, value: string): Partial<FeedQuery> {
  if (key === 'posted') return { posted: POSTED_DAYS.find((d) => d === value) ?? '' };
  if (key === 'field') return { field: parseFieldList(value) };
  if (key === 'pay') return { pay: value };
  if (key === 'remote') return { remote: value };
  return { minScore: value ? Number(value) : 0 };
}

/** The query change that clears every pill filter. */
export const CLEARED_FILTERS: Partial<FeedQuery> = {
  posted: '',
  field: [],
  pay: '',
  remote: '',
  minScore: 0,
};

/** A multi-select value with `option` switched on or off. */
export function toggleOption(value: string, option: string): string {
  const picked = value ? value.split(',') : [];
  return (picked.includes(option) ? picked.filter((v) => v !== option) : [...picked, option]).join(',');
}

/**
 * How a filter's value reads on its pill and chip: "Past week", or for Field
 * "Marketing", "Marketing, Sales", "Marketing, Sales + 2 more".
 */
export function valueLabel(def: FilterDef, value: string): string {
  if (!value) return def.anyLabel;
  const labelOf = (v: string) => def.options.find((o) => o.value === v)?.label ?? v;
  if (!def.multi) return labelOf(value);
  const names = value.split(',').map(labelOf);
  return names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} + ${names.length - 2} more`;
}

/**
 * The options a filter's menu lists. A multi-select drops "Any" (its menu
 * clears instead) and lists the biggest first, Other last, so the fields a
 * person's feed actually holds are at the top.
 */
export function menuOptions(def: FilterDef, counts: Record<string, number>): FilterOption[] {
  if (!def.multi) return def.options;
  return def.options
    .filter((o) => o.value !== '')
    .sort((a, b) => {
      if (a.value === 'other' || b.value === 'other') return a.value === 'other' ? 1 : -1;
      return (counts[b.value] ?? 0) - (counts[a.value] ?? 0);
    });
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Each item's field, worked out once: the facet counts test every item
 * against every field, and the title doesn't change.
 */
const fieldCache = new WeakMap<FeedItem, JobField>();
function fieldOfItem(item: FeedItem): JobField {
  let field = fieldCache.get(item);
  if (!field) {
    field = jobFieldOf(item.title);
    fieldCache.set(item, field);
  }
  return field;
}

/**
 * Whether one item passes one filter set to `value`. Empty value = no filter.
 * `now` anchors the Posted window; a job with no posting date is dated by when
 * Weavio first saw it.
 */
export function itemPassesFilter(item: FeedItem, key: FilterKey, value: string, now: number = Date.now()): boolean {
  if (!value) return true;
  if (key === 'posted') {
    const at = Date.parse(item.posted_at ?? item.first_seen_at);
    return Number.isFinite(at) && at >= now - Number(value) * DAY_MS;
  }
  if (key === 'field') return value.split(',').includes(fieldOfItem(item));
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
    posted: filterValue(query, 'posted'),
    field: filterValue(query, 'field'),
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
  now: number = Date.now(),
): FeedItem[] {
  const values = activeValues(query);
  return items.filter((item) => {
    if (!itemPassesSearch(item, query.q)) return false;
    for (const key of FILTER_KEYS) {
      if (key === except) continue;
      if (!itemPassesFilter(item, key, values[key], now)) return false;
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
  now: number = Date.now(),
): Record<FilterKey, Record<string, number>> {
  const out = {} as Record<FilterKey, Record<string, number>>;
  for (const def of FILTER_DEFS) {
    const base = applyFilters(items, query, def.key, now);
    const counts: Record<string, number> = {};
    // For Field each option counts its own jobs, whatever else is ticked:
    // ticking it adds exactly that many.
    for (const opt of def.options) {
      counts[opt.value] = base.filter((it) => itemPassesFilter(it, def.key, opt.value, now)).length;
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
  now: number = Date.now(),
): { key: FilterKey; label: string; value: string; restored: number }[] {
  const values = activeValues(query);
  const out: { key: FilterKey; label: string; value: string; restored: number }[] = [];
  for (const def of FILTER_DEFS) {
    const v = values[def.key];
    if (!v) continue;
    const withoutThis = applyFilters(items, query, def.key, now).length;
    out.push({ key: def.key, label: `${def.label}: ${valueLabel(def, v)}`, value: v, restored: withoutThis });
  }
  return out.sort((a, b) => b.restored - a.restored);
}
