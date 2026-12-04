'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { cx } from '@/components/ui';
import { feedHref, type FeedQuery } from './query';
import {
  CLEARED_FILTERS,
  FILTER_DEFS,
  filterPatch,
  filterValue,
  menuOptions,
  toggleOption,
  valueLabel,
  type FilterKey,
} from './filters';
import { FilterPill } from './FilterPill';

/**
 * The filter row: five pills on desktop, a "Filters" button + bottom sheet on
 * mobile, plus the applied-chip echo and Clear all. Filtering is live and lives
 * in the URL — no Apply button, and every filtered view is shareable and
 * back-button-safe.
 */
export function FeedFilterBar({
  query,
  counts,
  dreamCount = 0,
}: {
  query: FeedQuery;
  counts: Record<FilterKey, Record<string, number>>;
  /** Jobs in this tab at the person's dream companies; the toggle shows when there are any, or it's on. */
  dreamCount?: number;
}) {
  const router = useRouter();
  const [sheetOpen, setSheetOpen] = useState(false);

  function setFilter(key: FilterKey, value: string) {
    router.replace(feedHref(query, filterPatch(key, value)));
  }

  const applied = FILTER_DEFS.map((def) => ({ def, value: filterValue(query, def.key) })).filter(
    (a) => a.value !== '',
  );
  const activeCount = applied.length;

  function clearAll() {
    router.replace(feedHref(query, { ...CLEARED_FILTERS, q: '', source: '', country: '', dream: false }));
    setSheetOpen(false);
  }

  const searchActive = query.q.trim() !== '';
  const anythingApplied = applied.length > 0 || searchActive || query.dream;

  const dreamToggle =
    dreamCount > 0 || query.dream ? (
      <button
        type="button"
        aria-pressed={query.dream}
        onClick={() => router.replace(feedHref(query, { dream: !query.dream }))}
        className={cx(
          'flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
          query.dream
            ? 'border-accent bg-accent-soft text-accent-dark'
            : 'border-border-strong bg-surface hover:border-accent',
        )}
      >
        <span aria-hidden="true">★</span> Dream companies
        <span className="tabular-nums text-muted">{dreamCount}</span>
      </button>
    ) : null;

  return (
    <div className="mb-1">
      {/* Desktop: inline pills */}
      <div className="hidden flex-wrap items-center gap-2 sm:flex">
        {FILTER_DEFS.map((def) => (
          <FilterPill
            key={def.key}
            def={def}
            value={filterValue(query, def.key)}
            counts={counts[def.key]}
            onPick={(v) => setFilter(def.key, v)}
          />
        ))}
        {dreamToggle}
      </div>

      {/* Mobile: one Filters button with an active-count badge */}
      <div className="flex items-center gap-2 sm:hidden">
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="flex items-center gap-2 rounded-full border border-border-strong bg-surface px-4 py-2 text-[13px] font-semibold"
        >
          Filters
          {activeCount > 0 ? (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent-soft px-1 text-[11px] font-bold text-accent-dark">
              {activeCount}
            </span>
          ) : null}
        </button>
        {dreamToggle}
      </div>

      {/* Applied chips + Clear all — one wrapping line. Search echoes as a
          quoted chip, removable like any filter. */}
      {anythingApplied ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {searchActive ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#efd9c8] bg-accent-soft py-1 pl-[11px] pr-1.5 text-[12px] font-semibold text-accent-dark">
              &ldquo;{query.q}&rdquo;
              <button
                type="button"
                aria-label="Remove search"
                onClick={() => router.replace(feedHref(query, { q: '' }))}
                className="grid h-4 w-4 place-items-center rounded-full text-accent-dark/70 hover:bg-accent-dark/10 hover:text-accent-dark"
              >
                <span aria-hidden="true">×</span>
              </button>
            </span>
          ) : null}
          {applied.map(({ def, value }) => {
            const label = valueLabel(def, value);
            return (
              <span
                key={def.key}
                className="inline-flex items-center gap-1 rounded-full border border-[#efd9c8] bg-accent-soft py-1 pl-[11px] pr-1.5 text-[12px] font-semibold text-accent-dark"
              >
                {def.label}: {label}
                <button
                  type="button"
                  aria-label={`Remove ${def.label} filter`}
                  onClick={() => setFilter(def.key, '')}
                  className="grid h-4 w-4 place-items-center rounded-full text-accent-dark/70 hover:bg-accent-dark/10 hover:text-accent-dark"
                >
                  <span aria-hidden="true">×</span>
                </button>
              </span>
            );
          })}
          <button
            type="button"
            onClick={clearAll}
            className="ml-0.5 text-[12px] font-medium text-muted underline hover:text-foreground"
          >
            Clear all
          </button>
        </div>
      ) : null}

      {/* Mobile filter sheet */}
      {sheetOpen ? (
        <div className="fixed inset-0 z-50 sm:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            aria-label="Close filters"
            onClick={() => setSheetOpen(false)}
            className="absolute inset-0 bg-foreground/40"
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-2xl bg-surface p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[15px] font-bold">Filters</h2>
              {activeCount > 0 ? (
                <button type="button" onClick={clearAll} className="text-[12.5px] font-medium text-muted underline">
                  Clear all
                </button>
              ) : null}
            </div>

            {FILTER_DEFS.map((def) => {
              const current = filterValue(query, def.key);
              return (
                <div key={def.key} className="mb-4">
                  <p className="m-0 mb-2 text-[12.5px] font-bold text-muted">{def.label}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {menuOptions(def, counts[def.key]).map((opt) => {
                      const count = counts[def.key][opt.value] ?? 0;
                      const on = def.multi ? current.split(',').includes(opt.value) : opt.value === current;
                      return (
                        <button
                          key={opt.value || 'any'}
                          type="button"
                          aria-pressed={def.multi ? on : undefined}
                          onClick={() => setFilter(def.key, def.multi ? toggleOption(current, opt.value) : opt.value)}
                          className={cx(
                            'flex items-center gap-1.5 rounded-full border px-3 py-2 text-[13px] font-semibold transition',
                            on
                              ? 'border-accent bg-accent-soft text-accent-dark'
                              : 'border-border-strong bg-surface text-foreground',
                            count === 0 && !on && 'opacity-45',
                          )}
                        >
                          {opt.label}
                          <span className="text-[11.5px] tabular-nums text-muted">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              className="mt-2 w-full rounded-[11px] bg-accent-dark py-3 text-[15px] font-bold text-accent-fg"
            >
              Show roles
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
