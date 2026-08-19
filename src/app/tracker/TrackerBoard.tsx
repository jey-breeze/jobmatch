'use client';

import { useOptimistic, useState, useTransition } from 'react';
import { MatchBadge, cx } from '@/components/ui';
import { APPLICATION_STAGES, type ApplicationStage } from '@/lib/types';
import { updateApplicationStage } from './actions';
import { STAGE_LABELS, formatActionDate, type ApplicationCard } from './board';
import { StageSelect } from './StageSelect';

/**
 * Kanban board with drag-and-drop between columns. Uses React 19's
 * useOptimistic so a dropped card jumps to its new column instantly, then
 * settles to server truth when updateApplicationStage revalidates /tracker.
 *
 * Drag-and-drop is progressive enhancement (desktop, pointer): the per-card
 * StageSelect stays as the keyboard- and touch-accessible way to move a card.
 */
export function TrackerBoard({ cards, today }: { cards: ApplicationCard[]; today: string }) {
  const [, startTransition] = useTransition();
  const [optimisticCards, applyMove] = useOptimistic(
    cards,
    (state: ApplicationCard[], move: { id: string; stage: ApplicationStage }) =>
      state.map((c) => (c.id === move.id ? { ...c, stage: move.stage } : c)),
  );
  const [dragOver, setDragOver] = useState<ApplicationStage | null>(null);

  function move(id: string, stage: ApplicationStage) {
    startTransition(async () => {
      applyMove({ id, stage });
      await updateApplicationStage(id, stage);
    });
  }

  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid min-w-[760px] grid-cols-5 gap-3">
        {APPLICATION_STAGES.map((stage) => {
          const colCards = optimisticCards.filter((c) => c.stage === stage);
          return (
            <section
              key={stage}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOver !== stage) setDragOver(stage);
              }}
              onDragLeave={() => setDragOver((s) => (s === stage ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain');
                setDragOver(null);
                if (id) move(id, stage);
              }}
              className={cx(
                'rounded-xl p-1 transition',
                dragOver === stage ? 'bg-accent/10 ring-1 ring-accent/40' : 'ring-1 ring-transparent',
              )}
            >
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-muted">{STAGE_LABELS[stage]}</span>
                <span className="text-xs text-muted/70">{colCards.length}</span>
              </div>
              <div className="flex flex-col gap-2">
                {colCards.map((card) => (
                  <TrackerCard key={card.id} card={card} today={today} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function TrackerCard({ card, today }: { card: ApplicationCard; today: string }) {
  const overdue = card.nextActionDate !== null && card.nextActionDate <= today;
  const closed = card.stage === 'closed';

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', card.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      className={cx(
        'cursor-grab rounded-xl border border-border bg-surface p-2.5 active:cursor-grabbing',
        closed && 'opacity-70',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium" title={card.title}>
            {card.url ? (
              <a href={card.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {card.title}
              </a>
            ) : (
              card.title
            )}
          </p>
          <p className="truncate text-xs text-muted">{card.company}</p>
        </div>
        {card.score !== null ? <MatchBadge score={card.score} /> : null}
      </div>

      {card.nextActionDate && !closed ? (
        <p className={cx('mt-2 text-xs', overdue ? 'text-red-600' : 'text-muted')}>
          {card.nextActionNote ? `${card.nextActionNote} · ` : ''}
          {formatActionDate(card.nextActionDate, today)}
        </p>
      ) : null}

      <div className="mt-2">
        <StageSelect id={card.id} stage={card.stage} />
      </div>
    </div>
  );
}
