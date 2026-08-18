'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui';
import { REMOTE_MODES, type RemoteMode } from '@/lib/types';
import { feedHref, type FeedQuery } from './query';

export interface SourceOption {
  value: string;
  label: string;
}

export interface CountryOption {
  value: string;
}

const REMOTE_LABELS: Record<RemoteMode, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'Onsite',
};

const SELECT_CLASS =
  'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent';

/** Search + filter controls. URL-driven: every change replaces the route's search params. */
export function FeedFilters({
  query,
  sourceOptions,
  countryOptions,
}: {
  query: FeedQuery;
  sourceOptions: SourceOption[];
  countryOptions: CountryOption[];
}) {
  const router = useRouter();
  const [q, setQ] = useState(query.q);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function go(overrides: Partial<FeedQuery>) {
    const next = { ...query, ...overrides };
    // Keep the local text box in sync for navigations that didn't originate
    // from onSearchChange (e.g. the "Clear filters" button).
    setQ(next.q);
    router.push(feedHref(query, overrides));
  }

  function onSearchChange(value: string) {
    setQ(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => go({ q: value }), 350);
  }

  const hasFilters =
    query.q || query.minScore > 0 || query.remote || query.source || query.country;

  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      <div className="min-w-[220px] flex-1">
        <label className="mb-1.5 block text-xs font-medium text-muted">Search</label>
        <Input
          value={q}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Title or company…"
        />
      </div>

      <div className="w-36">
        <label className="mb-1.5 block text-xs font-medium text-muted">Min match</label>
        <select
          className={SELECT_CLASS}
          value={query.minScore}
          onChange={(e) => go({ minScore: Number(e.target.value) })}
        >
          <option value={0}>Any score</option>
          <option value={50}>50%+</option>
          <option value={65}>65%+</option>
          <option value={75}>75%+</option>
          <option value={85}>85%+</option>
        </select>
      </div>

      <div className="w-36">
        <label className="mb-1.5 block text-xs font-medium text-muted">Remote</label>
        <select
          className={SELECT_CLASS}
          value={query.remote}
          onChange={(e) => go({ remote: e.target.value })}
        >
          <option value="">Any</option>
          {REMOTE_MODES.map((m) => (
            <option key={m} value={m}>
              {REMOTE_LABELS[m]}
            </option>
          ))}
        </select>
      </div>

      <div className="w-44">
        <label className="mb-1.5 block text-xs font-medium text-muted">Source</label>
        <select
          className={SELECT_CLASS}
          value={query.source}
          onChange={(e) => go({ source: e.target.value })}
        >
          <option value="">Any source</option>
          {sourceOptions.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      <div className="w-44">
        <label className="mb-1.5 block text-xs font-medium text-muted">Country</label>
        <select
          className={SELECT_CLASS}
          value={query.country}
          onChange={(e) => go({ country: e.target.value })}
        >
          <option value="">Any country</option>
          {countryOptions.map((c) => (
            <option key={c.value} value={c.value}>
              {c.value}
            </option>
          ))}
        </select>
      </div>

      {hasFilters ? (
        <button
          type="button"
          onClick={() => go({ q: '', minScore: 0, remote: '', source: '', country: '' })}
          className="rounded-lg px-3 py-2 text-sm font-medium text-muted underline-offset-2 hover:text-foreground hover:underline"
        >
          Clear filters
        </button>
      ) : null}
    </div>
  );
}
