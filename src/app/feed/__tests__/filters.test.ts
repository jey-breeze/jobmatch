import { describe, expect, it } from 'vitest';
import type { FeedItem } from '@/lib/types';
import { DEFAULT_FEED_QUERY, type FeedQuery } from '../query';
import {
  applyFilters,
  facetCounts,
  FILTER_DEFS,
  filterPatch,
  itemPassesFilter,
  menuOptions,
  removableFilters,
  toggleOption,
  valueLabel,
} from '../filters';

function item(over: Partial<FeedItem>): FeedItem {
  return {
    job_id: 'j', title: 'Engineer', company: 'Acme', location: 'Remote',
    remote_mode: 'remote', salary_min: null, salary_max: null, salary_currency: 'USD',
    salary_period: 'year', description: null, url: 'u', source_type: 'greenhouse',
    source_name: null, posted_at: null, first_seen_at: '2026-01-01', score: 50,
    reasoning: null, signals: null as never, scored_by: 'heuristic', scored_at: '2026-01-01',
    status: 'pending', ...over,
  };
}
const q = (over: Partial<FeedQuery>): FeedQuery => ({ ...DEFAULT_FEED_QUERY, ...over });

describe('itemPassesFilter', () => {
  it('pay: posted only needs a salary on either bound', () => {
    expect(itemPassesFilter(item({ salary_min: 90000 }), 'pay', 'posted')).toBe(true);
    expect(itemPassesFilter(item({ salary_max: 90000 }), 'pay', 'posted')).toBe(true);
    expect(itemPassesFilter(item({}), 'pay', 'posted')).toBe(false);
  });
  it('pay: a threshold reads the top of the range', () => {
    expect(itemPassesFilter(item({ salary_min: 90000, salary_max: 120000 }), 'pay', '100000')).toBe(true);
    expect(itemPassesFilter(item({ salary_min: 90000 }), 'pay', '100000')).toBe(false);
    // No pay posted never clears a threshold.
    expect(itemPassesFilter(item({}), 'pay', '100000')).toBe(false);
  });
  it('remote matches the mode exactly', () => {
    expect(itemPassesFilter(item({ remote_mode: 'hybrid' }), 'remote', 'hybrid')).toBe(true);
    expect(itemPassesFilter(item({ remote_mode: 'remote' }), 'remote', 'hybrid')).toBe(false);
  });
  it('score is a floor', () => {
    expect(itemPassesFilter(item({ score: 72 }), 'score', '70')).toBe(true);
    expect(itemPassesFilter(item({ score: 68 }), 'score', '70')).toBe(false);
  });
  it('an empty value never filters', () => {
    expect(itemPassesFilter(item({}), 'pay', '')).toBe(true);
  });
});

describe('applyFilters', () => {
  const items = [
    item({ job_id: 'a', score: 80, remote_mode: 'remote', salary_min: 210000, salary_max: 210000 }),
    item({ job_id: 'b', score: 65, remote_mode: 'onsite' }),
    item({ job_id: 'c', score: 40, remote_mode: 'remote', salary_min: 90000, salary_max: 90000 }),
  ];
  it('applies every active filter', () => {
    expect(applyFilters(items, q({ remote: 'remote', minScore: 70 })).map((i) => i.job_id)).toEqual(['a']);
  });
  it('skips the excepted filter (for facet counts)', () => {
    // Skipping score, remote:remote leaves a and c.
    expect(applyFilters(items, q({ remote: 'remote', minScore: 70 }), 'score').map((i) => i.job_id))
      .toEqual(['a', 'c']);
  });
});

describe('facetCounts', () => {
  const items = [
    item({ score: 80, remote_mode: 'remote' }),
    item({ score: 65, remote_mode: 'remote' }),
    item({ score: 40, remote_mode: 'onsite' }),
  ];
  it("counts each option against the OTHER filters, not itself", () => {
    // Remote already set to remote; the score facet counts within remote rows.
    const f = facetCounts(items, q({ remote: 'remote' }));
    expect(f.score['']).toBe(2); // two remote rows
    expect(f.score['70']).toBe(1); // one remote row >= 70
    // The remote facet ignores its own current value, so Any counts all three.
    expect(f.remote['']).toBe(3);
    expect(f.remote['onsite']).toBe(1);
  });
});

describe('removableFilters', () => {
  const items = [item({ score: 80, remote_mode: 'onsite' }), item({ score: 50, remote_mode: 'remote' })];
  it('reports what each active filter, removed, would restore, most first', () => {
    const r = removableFilters(items, q({ remote: 'remote', minScore: 70 }));
    // remote:remote + 70 => zero. Removing remote => 1 (the 80/onsite). Removing 70 => 1 (the 50/remote).
    expect(r.map((x) => x.key).sort()).toEqual(['remote', 'score']);
    expect(r.every((x) => x.restored === 1)).toBe(true);
  });
  it('lists nothing when no filter is set', () => {
    expect(removableFilters(items, q({}))).toEqual([]);
  });
});

const NOW = Date.parse('2026-12-03T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 24 * 60 * 60 * 1000).toISOString();
const def = (key: string) => FILTER_DEFS.find((d) => d.key === key)!;

describe('the Posted filter', () => {
  it('keeps jobs posted inside the window', () => {
    expect(itemPassesFilter(item({ posted_at: daysAgo(2) }), 'posted', '3', NOW)).toBe(true);
    expect(itemPassesFilter(item({ posted_at: daysAgo(4) }), 'posted', '3', NOW)).toBe(false);
  });
  it('dates a job with no posting date by when Weavio first saw it', () => {
    expect(itemPassesFilter(item({ posted_at: null, first_seen_at: daysAgo(1) }), 'posted', '7', NOW)).toBe(true);
    expect(itemPassesFilter(item({ posted_at: null, first_seen_at: daysAgo(20) }), 'posted', '7', NOW)).toBe(false);
  });
  it('counts each window cumulatively', () => {
    const items = [0.5, 2, 5, 10, 40].map((d, i) => item({ job_id: String(i), posted_at: daysAgo(d) }));
    const f = facetCounts(items, q({}), NOW);
    expect(f.posted).toEqual({ '': 5, '1': 1, '3': 2, '7': 3, '14': 4, '30': 4 });
  });
});

describe('the Field filter', () => {
  const items = [
    item({ job_id: 'm', title: 'Marketing Manager' }),
    item({ job_id: 's', title: 'Account Executive' }),
    item({ job_id: 'e', title: 'Software Engineer' }),
  ];
  it('keeps jobs in any picked field', () => {
    expect(applyFilters(items, q({ field: ['marketing', 'sales'] }), undefined, NOW).map((i) => i.job_id)).toEqual([
      'm',
      's',
    ]);
  });
  it("counts each field's own jobs, whatever else is picked", () => {
    const f = facetCounts(items, q({ field: ['marketing'] }), NOW);
    expect(f.field.sales).toBe(1);
    expect(f.field.marketing).toBe(1);
    expect(f.field['']).toBe(3);
  });
  it('combines with the other filters', () => {
    const mixed = [...items, item({ job_id: 'm2', title: 'Brand Marketing Lead', score: 30 })];
    expect(applyFilters(mixed, q({ field: ['marketing'], minScore: 40 }), undefined, NOW).map((i) => i.job_id)).toEqual([
      'm',
    ]);
  });
});

describe('filter helpers', () => {
  it('toggleOption switches one option on and off', () => {
    expect(toggleOption('', 'sales')).toBe('sales');
    expect(toggleOption('sales', 'marketing')).toBe('sales,marketing');
    expect(toggleOption('sales,marketing', 'sales')).toBe('marketing');
  });
  it('valueLabel names up to two fields, then counts the rest', () => {
    expect(valueLabel(def('field'), '')).toBe('Any');
    expect(valueLabel(def('field'), 'marketing,sales')).toBe('Marketing, Sales');
    expect(valueLabel(def('field'), 'marketing,sales,design,legal')).toBe('Marketing, Sales + 2 more');
    expect(valueLabel(def('posted'), '7')).toBe('Past week');
    expect(valueLabel(def('posted'), '')).toBe('Any time');
  });
  it('menuOptions lists the biggest fields first and Other last, without Any', () => {
    const order = menuOptions(def('field'), { other: 50, sales: 10, design: 30 }).map((o) => o.value);
    expect(order.slice(0, 2)).toEqual(['design', 'sales']);
    expect(order[order.length - 1]).toBe('other');
    expect(order).not.toContain('');
    expect(menuOptions(def('posted'), {})[0].value).toBe('');
  });
  it('filterPatch writes each filter to its query field', () => {
    expect(filterPatch('posted', '7')).toEqual({ posted: '7' });
    expect(filterPatch('posted', '5')).toEqual({ posted: '' });
    expect(filterPatch('field', 'sales,bogus,marketing')).toEqual({ field: ['sales', 'marketing'] });
    expect(filterPatch('score', '')).toEqual({ minScore: 0 });
  });
  it('removableFilters names a multi-select by its picks', () => {
    const items = [item({ title: 'Marketing Manager', score: 30 })];
    const r = removableFilters(items, q({ field: ['marketing', 'sales'], minScore: 70 }), NOW);
    expect(r.find((x) => x.key === 'field')?.label).toBe('Field: Marketing, Sales');
  });
});
