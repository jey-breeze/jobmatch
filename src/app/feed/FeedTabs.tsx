import Link from 'next/link';
import { cx } from '@/components/ui';
import { FEED_TABS, feedHref, type FeedQuery } from './query';

/** Server-rendered, linkable tab bar — no client JS needed just to switch tabs. */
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
        return (
          <Link
            key={key}
            href={feedHref(query, { tab: key })}
            className={cx(
              '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition',
              active
                ? 'border-accent text-foreground'
                : 'border-transparent text-muted hover:text-foreground',
            )}
          >
            {label}
            <span
              className={cx(
                'rounded-full px-1.5 py-0.5 text-xs tabular-nums',
                active ? 'bg-accent/15 text-accent' : 'bg-border/60 text-muted',
              )}
            >
              {counts[key] ?? 0}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
