'use client';

import { useState } from 'react';
import { cx } from '@/components/ui';
import { APPLICATION_STAGES, type ApplicationStage } from '@/lib/types';
import { STAGE_LABELS, type ApplicationCard } from './board';
import { bandFor, daysBetween, formatAge } from './ageing';
import { StageSelect } from './StageSelect';

/**
 * Mobile is not a kanban.
 *
 * Five columns at 360px is either a horizontal scroll or five unreadable
 * slivers, and neither answers the question the board exists for. So below
 * 560px it becomes one list ordered by urgency, with the stage demoted to a
 * word on the company line and stage changes made from a picker rather than
 * by dragging.
 */

type Group = 'Overdue' | 'This week' | 'Later';

function groupFor(card: ApplicationCard, today: string): Group {
  const band = bandFor({
    stage: card.stage,
    nextActionNote: card.nextActionNote,
    nextActionDate: card.nextActionDate,
    today,
  });
  if (band.state === 'overdue') return 'Overdue';
  if (card.nextActionDate && daysBetween(`${today}T00:00:00Z`, card.nextActionDate) <= 7) {
    return 'This week';
  }
  return 'Later';
}

export function TrackerAgenda({ cards, today }: { cards: ApplicationCard[]; today: string }) {
  const [filter, setFilter] = useState<ApplicationStage | 'all'>('all');

  const visible = filter === 'all' ? cards : cards.filter((c) => c.stage === filter);
  const groups: Group[] = ['Overdue', 'This week', 'Later'];

  return (
    <div className="flex flex-col gap-4">
      {/* Filter chips scroll horizontally; the list underneath never does. */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <Chip active={filter === 'all'} onClick={() => setFilter('all')}>
          All {cards.length}
        </Chip>
        {APPLICATION_STAGES.map((stage) => {
          const n = cards.filter((c) => c.stage === stage).length;
          if (n === 0) return null;
          return (
            <Chip key={stage} active={filter === stage} onClick={() => setFilter(stage)}>
              {STAGE_LABELS[stage]} {n}
            </Chip>
          );
        })}
      </div>

      {groups.map((group) => {
        const items = visible.filter((c) => groupFor(c, today) === group);
        if (items.length === 0) return null;
        return (
          <section key={group} className="flex flex-col gap-2">
            <h2 className="text-[12.5px] font-bold uppercase tracking-[0.06em] text-muted">
              {group} · {items.length}
            </h2>
            {items.map((card) => (
              <AgendaRow key={card.id} card={card} today={today} />
            ))}
          </section>
        );
      })}

      {visible.length === 0 ? (
        <p className="rounded-[11px] border border-dashed border-border px-4 py-6 text-center text-[13px] text-muted">
          Nothing in {filter === 'all' ? 'your tracker' : STAGE_LABELS[filter as ApplicationStage]}.
        </p>
      ) : null}
    </div>
  );
}

function AgendaRow({ card, today }: { card: ApplicationCard; today: string }) {
  const band = bandFor({
    stage: card.stage,
    nextActionNote: card.nextActionNote,
    nextActionDate: card.nextActionDate,
    today,
  });
  const days = card.stageEnteredAt ? daysBetween(card.stageEnteredAt, today) : null;
  const overdue = band.state === 'overdue';

  return (
    <div
      className={cx(
        'overflow-hidden rounded-[11px] border bg-surface',
        overdue ? 'border-bad-line' : 'border-border',
      )}
    >
      <div className="px-3.5 py-3">
        <div className="flex items-baseline gap-2">
          <h3 className="m-0 min-w-0 flex-1 text-sm font-semibold leading-[1.32]">{card.title}</h3>
          {days !== null ? (
            <span
              className={cx(
                'shrink-0 text-[11.5px] font-bold tabular-nums',
                overdue ? 'text-danger' : 'text-muted',
              )}
            >
              {formatAge(days)}
            </span>
          ) : null}
        </div>
        {/* Stage demoted to a word on the company line — the column it would
            have lived in does not exist here. */}
        <p className="m-0 mt-0.5 truncate text-[12.5px] text-muted">
          {card.company} · {STAGE_LABELS[card.stage]}
        </p>
      </div>

      <div
        className={cx(
          'flex min-h-[44px] items-center gap-2 border-t px-3.5 py-2.5 text-[13px]',
          overdue ? 'border-bad-line bg-bad-bg font-bold text-danger' : 'border-hairline bg-tile text-muted',
        )}
      >
        <span
          aria-hidden="true"
          className={cx('h-1.5 w-1.5 shrink-0 rounded-full', overdue ? 'wpulse bg-danger' : 'bg-accent')}
        />
        <span className="min-w-0 flex-1">{band.text}</span>
      </div>

      <div className="border-t border-hairline px-3.5 py-2.5">
        <StageSelect id={card.id} stage={card.stage} />
      </div>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        'min-h-11 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        active
          ? 'border-accent bg-accent-strong text-accent-fg'
          : 'border-border bg-surface text-muted',
      )}
    >
      {children}
    </button>
  );
}
