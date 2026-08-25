import Link from 'next/link';
import { cx } from '@/components/ui';
import { FEED_TABS, feedHref, type FeedQuery } from './query';

/**
 * The four stage tabs, underline style. Server-rendered links — switching tabs
 * is a navigation, not client state.
 *
 * A zero-count badge is outlined rather than filled: quieter, same size, still
 * full-contrast text. Fading it to low opacity would fail the contrast rule and
 * read as disabled when the tab is perfectly usable.
 */
export function FeedTabs({
  query,
  counts,
}: {
  query: FeedQuery;
  counts: Record<string, number>;
}) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-border">
      {FEED_TABS.map(({ key, label }) => {
        const active = query.tab === key;
        const count = counts[key] ?? 0;
        return (
          <Link
            key={key}
            href={feedHref(query, { tab: key })}
            aria-current={active ? 'page' : undefined}
            className={cx(
              '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-[13.5px] font-semibold transition',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              active
                ? 'border-accent text-accent-dark'
                : 'border-transparent text-muted hover:text-foreground',
            )}
          >
            {label}
            <span
              className={cx(
                'rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                count === 0
                  ? 'border border-border text-muted'
                  : active
                    ? 'bg-accent-soft text-accent-dark'
                    : 'bg-background text-muted',
              )}
            >
              {count}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
