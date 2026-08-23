import Link from 'next/link';
import { TrackView } from '@/lib/analytics/TrackView';

/**
 * The teaser page behind a "soon" nav item.
 *
 * A real page rather than a grayed-out stub, for two reasons. Dead-looking
 * navigation erodes trust — the show-disabled convention is for actions that
 * will enable in this session, not for roadmap. And a page can be measured:
 * every visit records which tool people actually reach for, which is build
 * priority data no survey would give honestly.
 *
 * Says what the tool will do; promises no dates.
 */
export function StudioPlaceholder({
  tool,
  title,
  lede,
  points,
}: {
  tool: 'resume_builder' | 'cover_letter_builder' | 'interview_coach';
  title: string;
  lede: string;
  points: string[];
}) {
  return (
    <div className="mx-auto max-w-xl">
      <TrackView event="studio_viewed" props={{ tool }} />

      <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent">
        Coming soon
      </span>
      <h1 className="mt-3 text-xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted">{lede}</p>

      <ul className="mt-5 space-y-2.5">
        {points.map((point) => (
          <li key={point} className="flex gap-2.5 text-sm">
            <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            <span className="min-w-0 flex-1">{point}</span>
          </li>
        ))}
      </ul>

      <p className="mt-6 text-sm text-muted">
        Until then, the{' '}
        <Link href="/feed" className="font-medium text-accent hover:underline">
          feed
        </Link>{' '}
        is where the work is.
      </p>
    </div>
  );
}
