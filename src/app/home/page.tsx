import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { loadHome } from './load';
import { NeedsYou, StartReviewingBar, TodaysQueue, WhatHappensNext, YourSearch, YourToolkit } from './HomeZones';
import { TrackView } from '@/lib/analytics/TrackView';
import { AddResumeCard } from '@/components/AddResumeCard';

/**
 * Home — the screen after login.
 *
 * Not a dashboard and not an inbox: it answers "what do I do right now?" and
 * hands the user one bounded task. Zone order is fixed — deadlines, then the
 * queue, then the statistics. Statistics never lead.
 *
 * Server Component. Everything is awaited before the first paint, so there is
 * no flash of empty state; the skeleton exists for the navigation itself.
 */
export default async function HomePage() {
  const data = await loadHome();
  if (!data) redirect('/login');

  const dayOne = data.lifecycle === 'day_one';

  // The date is the heading once there is history; on the first visit a
  // welcome does more work than today's date.
  const heading = dayOne
    ? data.greeting
    : new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${data.today}T12:00:00Z`));

  const sub = dayOne
    ? data.hasResume
      ? "Your résumé's parsed and we've scored your first roles. Here's where to start."
      : "We've scored your first roles from your answers. Here's where to start."
    : data.needsYou.length > 0
      ? `${data.needsYou.length === 1 ? 'One thing needs' : `${data.needsYou.length} things need`} you, then today's queue.`
      : "Nothing's waiting on you. Here's today's queue.";

  return (
    <div className="mx-auto w-full max-w-[760px] pb-20 sm:pb-0">
      <TrackView
        event="home_viewed"
        props={{ needs_you_count: data.needsYou.length, queue_count: data.queueCount }}
      />
      <h1 className="m-0 mb-[3px] text-[22px] font-bold tracking-[-0.015em]">{heading}</h1>
      <p className="m-0 mb-5 text-[13.5px] text-muted">{sub}</p>

      {data.hasResume ? null : <AddResumeCard className="mb-3.5" />}

      {data.queueCount === 0 && data.needsYou.length === 0 ? (
        <div className="flex flex-col gap-3.5">
          <Alert tone="info">
            No scored roles yet. Ingestion runs daily — check back, or run it from Settings.
          </Alert>
          {data.showToolkit ? <YourToolkit /> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          {/* Zone 1 renders only when non-empty. */}
          {data.needsYou.length > 0 ? <NeedsYou items={data.needsYou} /> : null}

          {data.queueCount > 0 ? <TodaysQueue data={data} lifecycle={data.lifecycle} /> : null}

          {/* Day 1 has no history to count, so it gets the forward-looking
              bubble instead of statistics that would all read zero. */}
          {dayOne ? <WhatHappensNext /> : <YourSearch counts={data.counts} />}

          {data.showToolkit ? <YourToolkit /> : null}

          {data.queueCount > 0 ? <StartReviewingBar /> : null}
        </div>
      )}
    </div>
  );
}
