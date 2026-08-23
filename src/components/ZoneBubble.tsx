import type { ReactNode } from 'react';
import { cx } from '@/components/ui';

/**
 * A translucent zone container with its header inside it.
 *
 * Shared by Home's three zones and the Tracker board's five columns — the
 * handoffs specify the same object in both places, and the point of factoring
 * it out is that the two pages cannot drift apart later.
 *
 * `quiet` is the terminal variant: Home's "Your search" and "What happens
 * next", and the Tracker's Closed column. Lighter fill, dimmer edge, a grey
 * dot and a lighter label weight — the same relationship in both.
 */
export function ZoneBubble({
  label,
  count,
  tone = 'default',
  quiet = false,
  children,
  className,
  ...rest
}: {
  label: string;
  /** Rendered right-aligned in the header. Omit for a zone with no count. */
  count?: ReactNode;
  /** `danger` turns the header dot red — used when the zone holds overdue work. */
  tone?: 'default' | 'danger';
  quiet?: boolean;
  children: ReactNode;
  className?: string;
  /** Forwarded to the section. The Tracker attaches its drop handlers here so
   *  the area that accepts a drop is the same area that highlights. */
} & React.HTMLAttributes<HTMLElement>) {
  return (
    <section
      {...rest}
      className={cx(
        'flex flex-col gap-[9px] rounded-[14px] border p-[10px] md:p-[11px]',
        quiet ? 'border-dim-line bg-surface/60' : 'border-border bg-surface/55',
        className,
      )}
    >
      <div className="flex items-center gap-2 px-[3px] pb-1 pt-0.5">
        <span
          aria-hidden="true"
          className={cx(
            'h-2 w-2 shrink-0 rounded-full',
            quiet ? 'bg-dim-dot' : tone === 'danger' ? 'bg-danger' : 'bg-accent',
          )}
        />
        <h2
          className={cx(
            'min-w-0 flex-1 text-[12.5px]',
            quiet ? 'font-semibold text-muted' : 'font-bold text-foreground',
          )}
        >
          {label}
        </h2>
        {count !== undefined ? <div className="shrink-0">{count}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** The plain right-aligned count. Tabular so columns of digits line up. */
export function ZoneCount({ value }: { value: number }) {
  return (
    <span className="text-[12.5px] font-semibold tabular-nums text-muted">{value}</span>
  );
}

/** The count when the zone holds overdue work — a red pill rather than grey text. */
export function ZoneAlertCount({ value }: { value: number }) {
  return (
    <span className="rounded-full bg-bad-bg px-2 py-px text-[11px] font-bold tabular-nums text-danger">
      {value}
    </span>
  );
}
