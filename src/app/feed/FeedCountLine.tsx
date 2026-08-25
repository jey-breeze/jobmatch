import type { FeedSort } from './query';

const SORT_LABEL: Record<FeedSort, string> = {
  match: 'sorted by match',
  newest: 'sorted by newest',
  pay: 'sorted by pay',
};

/**
 * One sentence of orientation under the toolbar.
 *
 * At rest it names the total and the real score range, and defends that range
 * in plain language — most scores are modest, and that is the honest shape of
 * the feed, not a bug. When a filter is active it switches to "N of M match
 * your filters" so the narrowing is legible. Never inflates: the range is the
 * measured min/max of the current tab.
 */
export function FeedCountLine({
  total,
  shown,
  filtersActive,
  sort,
  scoreLo,
  scoreHi,
}: {
  total: number;
  shown: number;
  filtersActive: boolean;
  sort: FeedSort;
  scoreLo: number;
  scoreHi: number;
}) {
  return (
    <p className="m-0 mb-2 mt-1 text-[12.5px] leading-[1.5] text-muted">
      {filtersActive ? (
        <>
          <span className="font-semibold text-foreground">
            {shown.toLocaleString()} of {total.toLocaleString()}
          </span>{' '}
          match your filters
        </>
      ) : (
        <>
          <span className="font-semibold text-foreground">
            {total.toLocaleString()} {total === 1 ? 'role' : 'roles'}
          </span>{' '}
          · {SORT_LABEL[sort]}
          {scoreHi > 0 ? (
            <>
              {' '}
              · scores here run {scoreLo}–{scoreHi}, and only the top handful are strong fits —
              that&rsquo;s honest, not broken.
            </>
          ) : null}
        </>
      )}
    </p>
  );
}
