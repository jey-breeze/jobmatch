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
import { NeedsYouRow } from './NeedsYouRow';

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
        <NeedsYouRow key={item.id} item={item} />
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
  // The best score in the queue: dream companies that fit go first, so the
  // first row isn't always the highest.
  const top = data.topQueuedScore;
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
            {copy.body ? (
              <p className="m-0 text-[13px] leading-[1.5] text-muted [text-wrap:pretty]">
                {copy.body}
              </p>
            ) : null}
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

const TOOLKIT: { href: string; name: string; does: string }[] = [
  { href: '/feed', name: 'Feed', does: 'Jobs scored against your resume. Open one to see which requirements you meet and which you don\u2019t.' },
  { href: '/studio/resume', name: 'Resume Builder', does: 'A version of your resume tailored to one saved job. Your original isn\u2019t changed.' },
  { href: '/studio/cover-letter', name: 'Cover Letter Builder', does: 'Three cover letters for one saved job, in different styles. Pick one and download it.' },
  { href: '/studio/coach', name: 'Interview Coach', does: 'Practice questions built from the job\u2019s gaps, with feedback on each answer.' },
  { href: '/tracker', name: 'Tracker', does: 'Every application in one place, with what\u2019s due next.' },
  { href: '/extension', name: 'Browser Extension', does: 'Save jobs from any job site, tailor your resume and fill in applications without leaving the page.' },
];

/**
 * "Your toolkit": one line on what each tool does, and a link to it, for a
 * new user's first week (showToolkit). Plain links, no overlay, nothing that
 * can sit on top of the page.
 */
export function YourToolkit() {
  return (
    <ZoneBubble label="Your toolkit" quiet>
      <ul className="m-0 grid list-none gap-[9px] p-0 md:grid-cols-2">
        {TOOLKIT.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              className="block h-full rounded-[11px] border border-border bg-surface px-[15px] py-[12px] transition-colors duration-140 hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              <b className="block text-[13.5px] font-bold text-foreground">{t.name} →</b>
              <span className="mt-[3px] block text-[12.5px] leading-[1.5] text-muted">{t.does}</span>
            </Link>
          </li>
        ))}
      </ul>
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

/**
 * New at your dream companies (docs/DREAM-COMPANIES-PLAN.md). Renders only
 * when there is something: undecided roles from the last week that fit well
 * enough to be worth a look.
 */
export function DreamNew({ roles, count }: { roles: HomeData['dreamNew']; count: number }) {
  return (
    <ZoneBubble label="New at your dream companies" count={<ZoneCount value={count} />}>
      <div className="rounded-[11px] border border-border bg-surface px-[14px] py-[10px] shadow-[0_1px_2px_rgba(60,40,20,.05)]">
        {roles.map((role) => (
          <Link
            key={role.jobId}
            href={`/feed?job=${role.jobId}`}
            className="flex items-baseline gap-[9px] rounded-lg px-1 py-[5px] text-[13px] transition-colors hover:bg-tile focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span aria-hidden="true" className="text-accent">
              ★
            </span>
            <span className="min-w-0 flex-1 truncate">
              {role.title} <span className="text-[12px] text-muted">· {role.company}</span>
            </span>
            <span className="shrink-0 font-bold tabular-nums text-muted">{role.score}</span>
          </Link>
        ))}
        {count > roles.length ? (
          <Link
            href="/feed?dream=1"
            className="mt-[5px] inline-block px-1 text-[12px] font-semibold text-accent-dark underline-offset-2 hover:underline"
          >
            See all {count} →
          </Link>
        ) : null}
      </div>
    </ZoneBubble>
  );
}
