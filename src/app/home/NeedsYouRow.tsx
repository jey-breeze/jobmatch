'use client';

import Link from 'next/link';
import { cx } from '@/components/ui';
import { useTrack } from '@/lib/analytics/useTrack';
import type { NeedsYouItem } from './home-data';

/**
 * One "Needs you" row. A client component only so the click can be recorded:
 * the whole row is a link, and `needs_you_item_actioned` carries the kind so we
 * can see which prompts actually move people. Fire-and-forget — the navigation
 * never waits on the event.
 */
export function NeedsYouRow({ item }: { item: NeedsYouItem }) {
  const track = useTrack();

  return (
    <Link
      href={item.href}
      onClick={() => track('needs_you_item_actioned', { kind: item.kind })}
      className={cx(
        // Below 560px the row stacks: the inline button squeezed the body
        // to ~150px, which wrapped a long action to five lines of two words
        // and pushed its age off the row entirely. Same content, two-line
        // layout, full-width 44px target — measured at 372px.
        'group flex flex-col gap-2.5 rounded-[11px] border bg-surface px-3.5 py-3 transition-all duration-140 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:flex-row sm:items-center sm:gap-3',
        item.overdue
          ? 'border-bad-line shadow-[0_2px_8px_-4px_rgba(180,71,47,.35)]'
          : 'border-border shadow-[0_1px_2px_rgba(60,40,20,.05)] hover:shadow-[0_4px_12px_-6px_rgba(60,40,20,.3)]',
      )}
    >
      <span className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
        {/* Status is dot plus wording, never colour alone — it survives
            greyscale. Only this dot animates, and only when overdue. */}
        <span
          aria-hidden="true"
          className={cx(
            'mt-1.5 h-[7px] w-[7px] shrink-0 rounded-full sm:mt-0',
            item.overdue ? 'wpulse bg-danger' : 'bg-accent',
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold leading-[1.35]">{item.title}</span>
          <span className="block truncate text-[12.5px] text-muted">{item.detail}</span>
        </span>
        <span
          className={cx(
            'shrink-0 text-[11.5px] font-bold tabular-nums',
            item.overdue ? 'text-danger' : 'text-muted',
          )}
        >
          {item.ageDays}d{item.overdue ? <span className="sr-only"> overdue</span> : null}
        </span>
      </span>
      <span className="flex min-h-[44px] shrink-0 items-center justify-center rounded-[9px] border border-border bg-surface px-3 text-[12.5px] font-semibold transition-colors group-hover:border-accent group-hover:bg-accent-soft group-hover:text-accent-dark sm:min-h-0 sm:py-1.5">
        {item.actionLabel}
      </span>
    </Link>
  );
}
