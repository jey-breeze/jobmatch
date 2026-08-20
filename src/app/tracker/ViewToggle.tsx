'use client';

import { useOptimistic, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { cx } from '@/components/ui';

export type TrackerView = 'board' | 'table';

const TABS: { key: TrackerView; label: string; href: string }[] = [
  { key: 'board', label: 'Board', href: '/tracker' },
  { key: 'table', label: 'Table', href: '/tracker?view=table' },
];

/**
 * Board/Table switch with a sliding thumb. The active pill is an absolutely-
 * positioned element that translates between the two tabs; `useOptimistic` moves
 * it the instant a tab is clicked, so it slides while the (server-rendered) view
 * swap is still in flight rather than popping into place after navigation.
 *
 * Both tabs are fixed-width (`w-16`), so the thumb — the same width — lands
 * exactly on a tab with `translateX(0)` / `translateX(100%)`.
 */
export function ViewToggle({ view }: { view: TrackerView }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [optimisticView, setOptimisticView] = useOptimistic(view);

  function select(next: TrackerView, href: string) {
    if (next === optimisticView) return;
    startTransition(() => {
      setOptimisticView(next);
      router.push(href);
    });
  }

  return (
    <div className="relative flex rounded-xl border border-border bg-background p-1">
      <span
        aria-hidden="true"
        className="absolute inset-y-1 left-1 w-16 rounded-lg bg-surface shadow-[0_1px_2px_rgba(42,35,32,0.12)] transition-transform duration-300 ease-out"
        style={{ transform: optimisticView === 'table' ? 'translateX(100%)' : 'translateX(0)' }}
      />
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => select(t.key, t.href)}
          aria-pressed={optimisticView === t.key}
          className={cx(
            'relative z-10 w-16 rounded-lg py-1 text-center text-xs font-semibold transition-colors',
            optimisticView === t.key ? 'text-foreground' : 'text-muted hover:text-foreground',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
