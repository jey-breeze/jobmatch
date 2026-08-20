'use client';

import { useOptimistic, useState, useTransition } from 'react';
import { MatchBadge, cx } from '@/components/ui';
import { APPLICATION_STAGES, type ApplicationStage } from '@/lib/types';
import { updateApplicationStage } from './actions';
import { STAGE_ACCENT, STAGE_LABELS, type ApplicationCard } from './board';
import { NextActionEditor } from './NextActionEditor';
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
          const accent = STAGE_ACCENT[stage];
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
                'rounded-2xl p-1.5 transition',
                dragOver === stage
                  ? 'bg-accent/10 ring-2 ring-accent/40'
                  : 'ring-1 ring-transparent',
              )}
            >
              <div className="mb-2.5 flex items-center gap-2 px-1.5 pt-1">
                <span className={cx('h-2 w-2 shrink-0 rounded-full', accent.dot)} aria-hidden="true" />
                <span className="text-xs font-semibold tracking-wide">{STAGE_LABELS[stage]}</span>
                <span
                  className={cx(
                    'ml-auto rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                    accent.soft,
                    accent.text,
                  )}
                >
                  {colCards.length}
                </span>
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
  const closed = card.stage === 'closed';

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', card.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      className={cx(
        'group cursor-grab rounded-2xl border border-border/70 bg-surface p-2.5 transition',
        'shadow-[0_8px_24px_-18px_rgba(42,35,32,0.2)]',
        'hover:-translate-y-px hover:border-[#e39a6e] active:cursor-grabbing',
        closed && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-xs font-bold text-accent">
          {card.company.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold" title={card.title}>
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

      {!closed ? (
        <div className="mt-2.5">
          <NextActionEditor
            id={card.id}
            date={card.nextActionDate}
            note={card.nextActionNote}
            today={today}
          />
        </div>
      ) : null}

      <div className="mt-2">
        <StageSelect id={card.id} stage={card.stage} />
      </div>
    </div>
  );
}
