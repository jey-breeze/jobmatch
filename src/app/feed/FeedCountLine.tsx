import type { FeedSort } from './query';

const SORT_LABEL: Record<FeedSort, string> = {
  match: 'sorted by match',
  newest: 'sorted by newest',
  pay: 'sorted by pay',
};

/**
 * One line of orientation under the toolbar: how many roles and how they're
 * sorted. When a filter is active it switches to "N of M match your filters"
 * so the narrowing is legible.
 */
export function FeedCountLine({
  total,
  shown,
  filtersActive,
  sort,
}: {
  total: number;
  shown: number;
  filtersActive: boolean;
  sort: FeedSort;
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
        </>
      )}
    </p>
  );
}
