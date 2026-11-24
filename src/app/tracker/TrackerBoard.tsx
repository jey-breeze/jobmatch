'use client';

import { useOptimistic, useRef, useState, useTransition } from 'react';
import { ZoneBubble, ZoneCount } from '@/components/ZoneBubble';
import { cx } from '@/components/ui';
import { APPLICATION_STAGES, type ApplicationStage } from '@/lib/types';
import { updateApplicationStage } from './actions';
import { COLUMN_PREVIEW, orderColumn, STAGE_LABELS, type ApplicationCard } from './board';
import { TrackerCard } from './TrackerCard';

/**
 * The board: one attached bubble per stage, cards inside it.
 *
 * A column is one object you drop into — header, cards, drop zone and the add
 * affordance all share a container — rather than a header strip floating above
 * loose cards. Five columns fill the width and never scroll horizontally;
 * below 1180px they wrap to a second row rather than compressing further.
 *
 * `useOptimistic` moves the card the instant it lands, then settles to server
 * truth when the action revalidates. Without it the card sits in its old
 * column for a round trip, which reads as a failed drop. A moved card is
 * stamped as entering its new stage now, so it lands at the top of that
 * column rather than below the fold of a collapsed one.
 *
 * Long columns show their first few cards (COLUMN_PREVIEW) with "Show more";
 * dropping onto a collapsed column still works, since the whole bubble is the
 * drop zone.
 */

/** Copy for an empty column, specific to what lands there. */
const EMPTY_COPY: Record<ApplicationStage, [string, string]> = {
  saved: ['Roles you save', 'from the feed land here'],
  applied: ['Move a card here', 'once you apply'],
  interview: ['Drop a card here', 'when you land an interview'],
  offer: ['Offers land here', ''],
  closed: ['Roles that ended,', 'either way'],
};

export function TrackerBoard({ cards, today }: { cards: ApplicationCard[]; today: string }) {
  const [, startTransition] = useTransition();
  const [optimisticCards, applyMove] = useOptimistic(
    cards,
    (state: ApplicationCard[], move: { id: string; stage: ApplicationStage }) =>
      state.map((c) =>
        c.id === move.id ? { ...c, stage: move.stage, stageEnteredAt: new Date().toISOString() } : c,
      ),
  );
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<ApplicationStage | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<ApplicationStage>>(new Set());
  // Moves are announced rather than shown, because the card leaves the
  // keyboard user's focus context when it changes column.
  const [announcement, setAnnouncement] = useState('');
  const [error, setError] = useState<string | null>(null);
  const liveRegion = useRef<HTMLDivElement>(null);

  function move(card: ApplicationCard, stage: ApplicationStage) {
    if (stage === card.stage) return;
    setError(null);
    setAnnouncement(`${card.title} moved to ${STAGE_LABELS[stage]}`);
    startTransition(async () => {
      applyMove({ id: card.id, stage });
      const result = await updateApplicationStage(card.id, stage);
      // The optimistic move reverts on its own when the transition ends, so a
      // failure looks exactly like the card refusing to move. Saying why is
      // the difference between a bug and a message.
      if (result?.error) {
        setError(result.error);
        setAnnouncement(`${card.title} could not be moved. ${result.error}`);
      }
    });
  }

  /**
   * Keyboard equivalent of a drag: modifier + arrow shifts a focused card one
   * column. Plain arrows are left alone so they still scroll the page.
   */
  function onCardKeyDown(e: React.KeyboardEvent, card: ApplicationCard) {
    if (!e.altKey && !e.metaKey && !e.ctrlKey) return;
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (delta === 0) return;
    e.preventDefault();
    const next = APPLICATION_STAGES[APPLICATION_STAGES.indexOf(card.stage) + delta];
    if (next) move(card, next);
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {APPLICATION_STAGES.map((stage) => {
          const columnCards = orderColumn(
            optimisticCards.filter((c) => c.stage === stage),
            today,
          );
          const isExpanded = expanded.has(stage);
          const shownCards = isExpanded ? columnCards : columnCards.slice(0, COLUMN_PREVIEW[stage]);
          const hiddenCount = columnCards.length - shownCards.length;
          const isTarget = dropTarget === stage;
          const [line1, line2] = EMPTY_COPY[stage];

          return (
            <ZoneBubble
              key={stage}
              label={STAGE_LABELS[stage]}
              count={<ZoneCount value={columnCards.length} />}
              quiet={stage === 'closed'}
              className={cx(
                'min-w-0 transition-colors duration-140',
                isTarget && 'border-accent bg-accent-soft',
              )}
              onDragOver={(e) => {
                e.preventDefault();
                setDropTarget(stage);
              }}
              onDragLeave={(e) => {
                // dragleave also fires when the pointer crosses onto a child,
                // which would clear the target and flicker the affordance on
                // every card the cursor passes over. Only a leave that exits
                // the column counts.
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                setDropTarget((current) => (current === stage ? null : current));
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain');
                const card = optimisticCards.find((c) => c.id === id);
                if (card) move(card, stage);
                setDropTarget(null);
                setDragging(null);
              }}
            >
              <div className="flex min-h-[64px] flex-col gap-[9px]">
                {isTarget ? (
                  <>
                    <span aria-hidden="true" className="h-[3px] rounded-full bg-accent" />
                    <p className="m-0 text-center text-[12px] font-semibold text-accent-dark">
                      Move to {STAGE_LABELS[stage]}
                    </p>
                  </>
                ) : null}

                {shownCards.map((card) => (
                  // The dragged card stays mounted and is styled as lifted,
                  // rather than being swapped for a placeholder. Replacing it
                  // removed the drag source from the DOM the instant the drag
                  // began, which aborts the drag in the browser AND destroys
                  // the element `onDragEnd` was attached to, so `dragging`
                  // never cleared and the slot stayed blank and inert.
                  <TrackerCard
                    key={card.id}
                    card={card}
                    today={today}
                    dragging={dragging === card.id}
                    tabIndex={0}
                    role="button"
                    aria-label={`${card.title} at ${card.company}, in ${STAGE_LABELS[card.stage]}. Hold Alt and press left or right arrow to move.`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', card.id);
                      e.dataTransfer.effectAllowed = 'move';
                      setDragging(card.id);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setDropTarget(null);
                    }}
                    onKeyDown={(e) => onCardKeyDown(e, card)}
                    className="cursor-grab active:cursor-grabbing"
                  />
                ))}

                {hiddenCount > 0 || (isExpanded && columnCards.length > COLUMN_PREVIEW[stage]) ? (
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpanded((current) => {
                        const next = new Set(current);
                        if (next.has(stage)) next.delete(stage);
                        else next.add(stage);
                        return next;
                      })
                    }
                    className="rounded-[10px] border border-border bg-surface/60 px-3 py-2 text-[12.5px] font-semibold text-muted transition-colors hover:border-accent hover:text-accent-dark"
                  >
                    {isExpanded ? 'Show fewer' : `Show ${hiddenCount} more`}
                  </button>
                ) : null}

                {columnCards.length === 0 && !isTarget ? (
                  <div className="rounded-[10px] border border-dashed border-border bg-surface/40 px-3 py-5 text-center text-[12px] leading-[1.45] text-muted">
                    {line1}
                    {line2 ? (
                      <>
                        <br />
                        {line2}
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </ZoneBubble>
          );
        })}
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-[13px] text-danger">
          {error}
        </p>
      ) : null}

      <div ref={liveRegion} aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </>
  );
}
