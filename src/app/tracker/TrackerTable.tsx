import { MatchBadge, cx } from '@/components/ui';
import { APPLICATION_STAGES } from '@/lib/types';
import { STAGE_ACCENT, type ApplicationCard } from './board';
import { NextActionEditor } from './NextActionEditor';
import { StageSelect } from './StageSelect';

/**
 * Table view of the tracker — the scan-everything counterpart to the board.
 * Rows are ordered by pipeline stage. Server-rendered; the per-row StageSelect
 * (a client component) handles moves.
 */
export function TrackerTable({ cards, today }: { cards: ApplicationCard[]; today: string }) {
  const rank = (stage: ApplicationCard['stage']) => APPLICATION_STAGES.indexOf(stage);
  const rows = [...cards].sort((a, b) => rank(a.stage) - rank(b.stage));

  return (
    <div className="overflow-x-auto rounded-2xl border border-border/70 bg-surface shadow-[0_1px_2px_rgba(42,35,32,0.04),0_12px_28px_-16px_rgba(42,35,32,0.18)]">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <th className="py-2.5 pl-4 pr-3 font-semibold">Role</th>
            <th className="py-2.5 pr-3 font-semibold">Company</th>
            <th className="py-2.5 pr-3 font-semibold">Match</th>
            <th className="w-36 py-2.5 pr-3 font-semibold">Stage</th>
            <th className="py-2.5 pr-4 font-semibold">Next action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((card) => {
            const closed = card.stage === 'closed';
            const accent = STAGE_ACCENT[card.stage];
            return (
              <tr
                key={card.id}
                className={cx(
                  'border-b border-border/60 transition last:border-0 hover:bg-background',
                  closed && 'opacity-70',
                )}
              >
                <td className="max-w-[240px] py-2.5 pl-4 pr-3" title={card.title}>
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cx('h-2 w-2 shrink-0 rounded-full', accent.dot)}
                      aria-hidden="true"
                    />
                    <span className="truncate font-semibold">
                      {card.url ? (
                        <a
                          href={card.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:underline"
                        >
                          {card.title}
                        </a>
                      ) : (
                        card.title
                      )}
                    </span>
                  </div>
                </td>
                <td className="max-w-[160px] truncate py-2.5 pr-3 text-muted">{card.company}</td>
                <td className="py-2.5 pr-3">
                  {card.score !== null ? <MatchBadge score={card.score} /> : <span className="text-muted">—</span>}
                </td>
                <td className="py-2.5 pr-3">
                  <StageSelect id={card.id} stage={card.stage} />
                </td>
                <td className="py-2.5 pr-4">
                  {closed ? (
                    <span className="text-muted">—</span>
                  ) : (
                    <NextActionEditor
                      id={card.id}
                      date={card.nextActionDate}
                      note={card.nextActionNote}
                      today={today}
                    />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
