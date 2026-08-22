import Link from 'next/link';
import { ZoneBubble, ZoneAlertCount, ZoneCount } from '@/components/ZoneBubble';
import { cx } from '@/components/ui';
import {
  moreLine,
  queueCopy,
  streakBars,
  streakLabel,
  type Lifecycle,
  type NeedsYouItem,
} from './home-data';
import type { HomeData } from './load';

/**
 * Zone 1 — Needs you. Renders only when non-empty; there is no "nothing due"
 * card, because a zone that appears empty every day trains the eye to skip it.
 *
 * One uniform list. Application reminders, contact follow-ups, offers and
 * closed roles all look identical, because to the reader they are the same
 * thing: something with a date on it.
 */
export function NeedsYou({ items }: { items: NeedsYouItem[] }) {
  const overdue = items.filter((i) => i.overdue).length;

  return (
    <ZoneBubble
      label="Needs you"
      tone={overdue > 0 ? 'danger' : 'default'}
      count={overdue > 0 ? <ZoneAlertCount value={items.length} /> : <ZoneCount value={items.length} />}
    >
      {items.map((item) => (
        <Link
          key={item.id}
          href={item.href}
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
      ))}
    </ZoneBubble>
  );
}

/** Zone 2 — Today's queue. The hero: one bounded task with a way in. */
export function TodaysQueue({
  data,
  lifecycle,
}: {
  data: HomeData;
  lifecycle: Lifecycle;
}) {
  const top = data.queue[0]?.score ?? null;
  const copy = queueCopy(lifecycle, data.queueCount, top, data.reviewedTotal);
  const more = moreLine(data.queueCount, data.lowestQueuedScore);
  const bars = streakBars(data.activeDates, data.today);

  return (
    <ZoneBubble label="Today's queue" count={<ZoneCount value={data.queueCount} />}>
      <div className="rounded-[11px] border border-border bg-surface p-5 shadow-[0_1px_2px_rgba(60,40,20,.05)] md:px-[22px] md:py-5">
        <div className="flex flex-col gap-5 md:flex-row md:items-center md:gap-[22px]">
          <div className="min-w-0 flex-1">
            <h3 className="m-0 mb-[5px] text-[19px] font-bold tracking-[-0.01em]">
              {copy.headline}
            </h3>
            <p className="m-0 text-[13px] leading-[1.5] text-muted [text-wrap:pretty]">
              {copy.body}
            </p>
            <Link
              href="/feed"
              className="mt-3.5 hidden rounded-[11px] bg-accent-strong px-[18px] py-2.5 text-[13.5px] font-bold text-accent-fg transition-colors duration-140 hover:bg-accent-dark active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground sm:inline-block"
            >
              Start reviewing
            </Link>

            {/* No streak on day one: with no history every bar is empty, which
                reads as a goal already failed rather than a record not started. */}
            {lifecycle !== 'day_one' ? (
              <div className="mt-3.5 flex items-center gap-[7px] text-[12px] text-muted">
                <span className="flex gap-[3px]" aria-hidden="true">
                  {bars.map((on, i) => (
                    <span
                      key={i}
                      className={cx('h-[5px] w-4 rounded-full', on ? 'bg-accent' : 'bg-streak-off')}
                    />
                  ))}
                </span>
                {streakLabel(bars)}
              </div>
            ) : null}
          </div>

          {data.queue.length > 0 ? (
            <div className="min-w-0 flex-1 border-t border-hairline pt-4 md:border-l md:border-t-0 md:pl-5 md:pt-0">
              {data.queue.map((role) => (
                <Link
                  key={role.jobId}
                  href={`/feed?job=${role.jobId}`}
                  className="flex items-baseline gap-[9px] rounded-lg px-1 py-[5px] text-[13px] transition-colors hover:bg-tile focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {role.title} <span className="text-[12px] text-muted">· {role.company}</span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-muted">{role.score}</span>
                </Link>
              ))}
              {more ? <div className="mt-[7px] px-1 text-[12px] text-muted">{more}</div> : null}
            </div>
          ) : null}
        </div>
      </div>
    </ZoneBubble>
  );
}

/** Zone 3 — Your search. Four numbers, no charts, no comparison to last week. */
export function YourSearch({ counts }: { counts: HomeData['counts'] }) {
  const tiles = [
    { value: counts.saved, label: 'saved' },
    { value: counts.applied, label: 'applied' },
    { value: counts.interviews, label: 'interviews' },
    { value: counts.reviewed, label: 'reviewed so far' },
  ];
  return (
    <ZoneBubble label="Your search" quiet>
      <div className="grid grid-cols-2 gap-[9px] md:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-[11px] border border-border bg-surface px-[15px] py-[13px]">
            <b
              className={cx(
                'block text-2xl font-bold leading-[1.1] tabular-nums',
                t.value === 0 ? 'text-muted' : 'text-foreground',
              )}
            >
              {t.value}
            </b>
            <span className="mt-[3px] block text-[12px] text-muted">{t.label}</span>
          </div>
        ))}
      </div>
    </ZoneBubble>
  );
}

/** Day 1's forward-looking bubble, in place of Needs you and Your search. */
export function WhatHappensNext() {
  return (
    <ZoneBubble label="What happens next" quiet>
      <div className="rounded-[11px] border border-dashed border-dim-line bg-surface/50 px-[18px] py-[15px] text-[13px] leading-[1.55] text-muted [text-wrap:pretty]">
        Nothing&rsquo;s due yet — you haven&rsquo;t applied anywhere. Once you do, this is where{' '}
        <b className="font-semibold text-foreground">
          follow-ups, quiet applications and expiring roles
        </b>{' '}
        will surface, so you never have to remember a date yourself.
      </div>
    </ZoneBubble>
  );
}

/**
 * The primary action, docked to the bottom of the viewport on mobile.
 *
 * Replaces the inline button below `sm` rather than duplicating it: the queue
 * card sits above the fold but scrolls away as the reader works down the page,
 * and the one thing they came to do should not scroll away with it.
 */
export function StartReviewingBar() {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-6px_20px_-12px_rgba(42,35,32,.3)] sm:hidden">
      <Link
        href="/feed"
        className="flex min-h-12 w-full items-center justify-center rounded-[11px] bg-accent-strong text-[13.5px] font-bold text-accent-fg transition-colors duration-140 hover:bg-accent-dark active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        Start reviewing
      </Link>
    </div>
  );
}
