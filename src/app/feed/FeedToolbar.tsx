'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { cx } from '@/components/ui';
import { feedHref, type FeedQuery, type FeedSort } from './query';

const SORTS: { value: FeedSort; label: string }[] = [
  { value: 'match', label: 'Best match' },
  { value: 'newest', label: 'Newest' },
  { value: 'pay', label: 'Pay: high to low' },
];

/**
 * Sticky search + sort bar. Filters are added here in the next pass; this ships
 * the search box (with its `/` shortcut) and the explicit sort control.
 *
 * Search is debounced into the URL so filtering stays shareable and
 * back-button-safe, without a navigation per keystroke.
 */
export function FeedToolbar({ query }: { query: FeedQuery }) {
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);

  // "/" focuses search unless the user is already typing somewhere.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== '/' || e.metaKey || e.ctrlKey) return;
      const el = document.activeElement;
      const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      if (typing) return;
      e.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Controlled, but reconciled to the URL when it changes from outside this
  // input — removing the search chip, or a back-button. React's supported
  // "adjust state during render" pattern: no effect, so no focus loss on our
  // own debounced pushes (query.q lands equal to what's typed).
  const [search, setSearch] = useState(query.q);
  const [urlQ, setUrlQ] = useState(query.q);
  if (query.q !== urlQ) {
    setUrlQ(query.q);
    setSearch(query.q);
  }

  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  function onSearch(value: string) {
    setSearch(value);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => {
      router.replace(feedHref(query, { q: value.trim() }));
    }, 250);
  }

  return (
    <div className="sticky top-0 z-20 -mx-4 flex flex-wrap items-center gap-2 bg-background px-4 py-2.5 sm:mx-0 sm:px-0">
      <div className="relative min-w-[220px] flex-1">
        <input
          ref={searchRef}
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Search titles and companies"
          className="w-full rounded-[10px] border border-border-strong bg-surface px-3 py-2 pr-9 text-[13.5px] outline-none transition focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[5px] border border-border-strong bg-background px-1.5 py-0.5 text-[11px] font-semibold text-muted"
        >
          /
        </kbd>
      </div>

      <label className="flex items-center gap-2 text-[12.5px] font-semibold text-muted">
        <span className="sr-only sm:not-sr-only">Sort</span>
        <select
          value={query.sort}
          onChange={(e) => router.replace(feedHref(query, { sort: e.target.value as FeedSort }))}
          className={cx(
            'rounded-[9px] border border-border-strong bg-surface px-2.5 py-2 text-[12.5px] font-semibold text-foreground outline-none',
            'focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          )}
        >
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
