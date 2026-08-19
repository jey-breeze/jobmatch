import Link from 'next/link';
import { cx } from '@/components/ui';
import { feedHref, type FeedQuery } from './query';

/**
 * Windowed page numbers: always the first and last page, plus the current page
 * and its immediate neighbours, with gaps collapsed to an ellipsis. Pure
 * function of (current, total) so it's easy to reason about.
 */
export function pageWindow(current: number, total: number): (number | 'gap')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);

  const pages = new Set<number>([1, total, current, current - 1, current + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);

  const out: (number | 'gap')[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) out.push('gap');
    out.push(p);
    prev = p;
  }
  return out;
}

export function Pagination({ query, totalPages }: { query: FeedQuery; totalPages: number }) {
  if (totalPages <= 1) return null;
  const current = Math.min(query.page, totalPages);
  const items = pageWindow(current, totalPages);

  return (
    <nav className="mt-6 flex items-center justify-center gap-1" aria-label="Feed pagination">
      {current > 1 ? (
        <Link
          href={feedHref(query, { page: current - 1 })}
          className="rounded-lg border border-border px-2.5 py-1.5 text-sm text-muted hover:text-foreground"
          rel="prev"
        >
          ← Prev
        </Link>
      ) : null}

      {items.map((item, i) =>
        item === 'gap' ? (
          <span key={`gap-${i}`} className="px-2 py-1.5 text-sm text-muted">
            …
          </span>
        ) : (
          <Link
            key={item}
            href={feedHref(query, { page: item })}
            aria-current={item === current ? 'page' : undefined}
            className={cx(
              'min-w-[2.25rem] rounded-lg border px-2.5 py-1.5 text-center text-sm',
              item === current
                ? 'border-accent bg-accent/15 font-medium text-accent'
                : 'border-border text-muted hover:text-foreground',
            )}
          >
            {item}
          </Link>
        ),
      )}

      {current < totalPages ? (
        <Link
          href={feedHref(query, { page: current + 1 })}
          className="rounded-lg border border-border px-2.5 py-1.5 text-sm text-muted hover:text-foreground"
          rel="next"
        >
          Next →
        </Link>
      ) : null}
    </nav>
  );
}
