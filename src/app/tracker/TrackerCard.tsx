import Link from 'next/link';
import { cx } from '@/components/ui';
import { ageTone, bandFor, daysBetween, formatAge, type Band } from './ageing';
import { readinessNote, type ApplicationCard } from './board';

/**
 * A role on the tracker board.
 *
 * Not the feed's job card and sharing no layout with it: the feed's job is
 * "should I want this?", the board's is "how old is this and what happens
 * next". No match score, no company logo, no salary — none of them help answer
 * the second question, and each would cost a row.
 *
 * `overflow-hidden` matters: the footer band is a full-bleed sibling of the
 * body, not a padded child. An earlier version put dot, label, sentence, badge
 * and date on one flex row inside a 230px card; the fixed items ate 173px and
 * the sentence wrapped one word per line.
 */
export function TrackerCard({
  card,
  today,
  dragging = false,
  ...rest
}: {
  card: ApplicationCard;
  today: string;
  dragging?: boolean;
} & React.HTMLAttributes<HTMLDivElement>) {
  const band = bandFor({
    stage: card.stage,
    nextActionNote: card.nextActionNote,
    nextActionDate: card.nextActionDate,
    today,
  });

  // Null when nothing records the current stage — cards that moved before the
  // event log existed. No age is rendered rather than substituting the card's
  // creation date, which describes something else.
  const days = card.stageEnteredAt ? daysBetween(card.stageEnteredAt, today) : null;
  const tone = days === null ? null : ageTone(days);
  const overdue = band.state === 'overdue';
  const closed = card.stage === 'closed';

  return (
    <div
      {...rest}
      className={cx(
        'overflow-hidden rounded-[11px] border bg-surface transition-all duration-140',
        // Tinted chrome marks the exception. Only overdue gets it — at six
        // cards in a column an all-tinted list is unreadable.
        overdue
          ? 'border-bad-line shadow-[0_2px_8px_-4px_rgba(180,71,47,.35)]'
          : closed
            ? 'border-dim-line opacity-[.72]'
            : 'border-border shadow-[0_1px_2px_rgba(60,40,20,.05)]',
        dragging
          ? 'rotate-[-2deg] scale-[.98] opacity-[.92] shadow-[0_14px_30px_-12px_rgba(60,40,20,.45)] motion-reduce:rotate-0 motion-reduce:scale-100'
          : 'hover:-translate-y-px hover:shadow-[0_5px_16px_-6px_rgba(60,40,20,.3)]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        rest.className,
      )}
    >
      <div className="px-[13px] py-3">
        <h3 className="m-0 text-sm font-semibold leading-[1.32] [overflow-wrap:anywhere]">
          {card.title}
        </h3>
        <p className="m-0 mt-0.5 truncate text-[12.5px] text-muted">{card.company}</p>

        {/* One variable-length string per row: the stage phrase flexes, the age
            is short and fixed-width beside it. Never "due Aug 18" here. */}
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
            {stagePhrase(card.stage, days)}
          </span>
          {days !== null ? (
            <span
              className={cx(
                'shrink-0 text-[11.5px] font-bold tabular-nums',
                tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning-ink' : 'text-muted',
              )}
            >
              {formatAge(days)}
            </span>
          ) : null}
        </div>

        {/* Only surfaces once a role reaches Interview: where the user stands
            for this interview, then a way to change it. The readiness note is
            plain text, no colour or badge — the count and the number are the
            message. draggable={false} so a click navigates rather than starting
            a card drag; stopPropagation keeps the parent's drag handlers off
            the link. */}
        {card.stage === 'interview' && card.jobId ? (
          <div className="mt-2.5">
            <p className="m-0 text-[11.5px] text-muted">{readinessNote(card.coach)}</p>
            <Link
              href={`/studio/coach?job_id=${card.jobId}&application_id=${card.id}`}
              draggable={false}
              onClick={(e) => e.stopPropagation()}
              className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-accent/10 px-2.5 py-1 text-[12px] font-semibold text-accent transition hover:bg-accent/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {card.coach.sessions > 0 ? `Practice again (${card.coach.sessions})` : 'Practice'}
            </Link>
          </div>
        ) : null}
      </div>

      <BandRow band={band} />
    </div>
  );
}

/**
 * The footer band — full-bleed, edge to edge, with its own top border.
 *
 * Same geometry in all four states; only the tint and the text weight change.
 * Status is a dot plus wording, never colour alone, so it survives greyscale.
 */
function BandRow({ band }: { band: Band }) {
  const style = {
    overdue: 'border-bad-line bg-bad-bg text-danger font-bold',
    scheduled: 'border-hairline bg-tile text-muted font-semibold',
    confirmed: 'border-hairline bg-ok-bg text-success font-semibold',
    none: 'border-hairline bg-background text-muted font-medium',
  }[band.state];

  const dot = {
    overdue: 'wpulse bg-danger',
    scheduled: 'bg-accent',
    confirmed: 'bg-success',
    none: 'bg-dim-dot',
  }[band.state];

  return (
    <div className={cx('flex items-start gap-2 border-t px-[13px] py-[9px] text-[12.5px]', style)}>
      <span aria-hidden="true" className={cx('mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full', dot)} />
      <span className="min-w-0 flex-1 [text-wrap:pretty]">{band.text}</span>
    </div>
  );
}

/**
 * The left half of the meta row.
 *
 * Says what the age is measuring, because "16d" alone is ambiguous on a board
 * where each column means something different. Falls back to naming the stage
 * when no event records the move.
 */
function stagePhrase(stage: ApplicationCard['stage'], days: number | null): string {
  if (days === null) return { saved: 'Saved', applied: 'Applied', interview: 'Interviewing', offer: 'Offer out', closed: 'Closed' }[stage];
  return { saved: 'Saved', applied: 'Applied', interview: 'In interview', offer: 'Offer out', closed: 'Closed' }[stage];
}
