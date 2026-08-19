import { MatchBadge, cx } from '@/components/ui';
import { APPLICATION_STAGES } from '@/lib/types';
import { type ApplicationCard } from './board';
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
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted">
            <th className="py-2 pr-3 font-medium">Role</th>
            <th className="py-2 pr-3 font-medium">Company</th>
            <th className="py-2 pr-3 font-medium">Match</th>
            <th className="w-36 py-2 pr-3 font-medium">Stage</th>
            <th className="py-2 font-medium">Next action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((card) => {
            const closed = card.stage === 'closed';
            return (
              <tr key={card.id} className={cx('border-b border-border/60', closed && 'opacity-70')}>
                <td className="max-w-[220px] truncate py-2 pr-3 font-medium" title={card.title}>
                  {card.url ? (
                    <a href={card.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                      {card.title}
                    </a>
                  ) : (
                    card.title
                  )}
                </td>
                <td className="max-w-[160px] truncate py-2 pr-3 text-muted">{card.company}</td>
                <td className="py-2 pr-3">
                  {card.score !== null ? <MatchBadge score={card.score} /> : <span className="text-muted">—</span>}
                </td>
                <td className="py-2 pr-3">
                  <StageSelect id={card.id} stage={card.stage} />
                </td>
                <td className="py-2">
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
