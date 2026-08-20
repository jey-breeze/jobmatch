import type { ReactNode } from 'react';
import { cx } from '@/components/ui';

/**
 * The live match panel — visible on every onboarding screen, per the handoff's
 * second hard rule ("the live match panel is always visible; every input moves
 * a number").
 *
 * Desktop: a fixed 288px column with a 1px left hairline.
 * Mobile (<=820px): the caller renders `LiveBar` instead — the handoff is
 * explicit that the panel becomes a sticky bottom bar, not a stacked block.
 *
 * `count` is null before there is anything to count (screen 01), which renders
 * the em-dash placeholder. It is never rendered as 0: a zero would read as
 * "nothing matches you" when the truth is "we haven't asked you anything yet".
 */

export interface PanelStat {
  label: string;
  value: number | null;
}

export function LivePanel({
  count,
  progress,
  health,
  stats,
  delta,
  children,
}: {
  count: number | null;
  /** 0–100 fill of the progress track. */
  progress: number;
  /** Sentence under the count — health line, or the screen's explanation. */
  health: ReactNode;
  stats?: PanelStat[];
  /** Change since the previous answer. Null when nothing has changed yet. */
  delta?: number | null;
  children?: ReactNode;
}) {
  return (
    <aside
      className="hidden w-72 shrink-0 border-l bg-[var(--wv-surface)] px-6 py-[26px] md:block"
      style={{ borderColor: 'var(--wv-line)' }}
      aria-label="Live matches"
    >
      <PanelHeading />

      {count === null ? (
        <div className="mt-1 text-[46px] leading-[1.05] text-[rgba(42,35,32,.25)]">—</div>
      ) : (
        <div className="mt-1 flex items-baseline gap-[7px]">
          <span className="text-[46px] font-normal leading-none text-[var(--wv-accent-strong)] tabular-nums">
            {count.toLocaleString()}
          </span>
          {delta ? (
            // Signed, so a drop reads as a drop. Green for growth per the
            // handoff; a reduction is muted rather than red — narrowing the
            // list is the point of the flow, not an error.
            <span
              className="text-[13px] font-medium tabular-nums"
              style={{ color: delta > 0 ? 'var(--wv-success)' : 'var(--wv-muted)' }}
            >
              {delta > 0 ? `+${delta}` : delta}
            </span>
          ) : (
            <span className="text-[13px] text-[var(--wv-muted)]">roles</span>
          )}
        </div>
      )}

      <ProgressTrack progress={progress} />

      <div className="text-[13px] leading-[1.5] text-[var(--wv-muted)]">{health}</div>

      {stats && stats.length > 0 ? (
        <>
          <div className="mt-[18px] h-px" style={{ background: 'var(--wv-line)' }} />
          <div className="mt-[14px] flex flex-col gap-[10px]">
            {stats.map((stat) => (
              <div
                key={stat.label}
                className="flex justify-between text-[13px] text-[var(--wv-muted)]"
              >
                {stat.label}
                {stat.value === null ? (
                  <span className="text-[rgba(42,35,32,.3)]">—</span>
                ) : (
                  <b className="font-bold text-[var(--wv-ink)] tabular-nums">
                    {stat.value.toLocaleString()}
                  </b>
                )}
              </div>
            ))}
          </div>
        </>
      ) : null}

      {children}
    </aside>
  );
}

function PanelHeading() {
  return (
    <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--wv-muted)]">
      Live matches
    </div>
  );
}

function ProgressTrack({ progress }: { progress: number }) {
  const pct = Math.max(0, Math.min(100, progress));
  return (
    <div
      className="mb-[10px] mt-[6px] h-1.5 overflow-hidden rounded-full"
      style={{ background: 'rgba(42,35,32,.08)' }}
      role="presentation"
    >
      <span
        className="block h-full rounded-full bg-[var(--wv-accent)] transition-[width] duration-[240ms] ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/**
 * Mobile counterpart: a sticky bottom bar carrying the count, two stats, a
 * "Details" affordance, and the screen's Back/primary pair. The handoff sizes
 * the primary to flex and asks for >=48px touch targets.
 */
export function LiveBar({
  count,
  summary,
  actions,
}: {
  count: number | null;
  /** Two short lines of stat text, e.g. "65 remote · 40 strong". */
  summary: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div
      className={cx(
        'sticky bottom-0 z-10 border-t bg-[var(--wv-surface)] px-[22px] pb-[18px] pt-3 md:hidden',
      )}
      style={{ borderColor: 'var(--wv-line)' }}
    >
      <div className="flex items-center gap-[10px]">
        {/* No numeral before there is a match count (screen 01): a placeholder
            dash sitting beside a real figure in the summary reads as a broken
            value rather than an empty one. */}
        {count === null ? null : (
          <span className="text-[30px] font-normal leading-none text-[var(--wv-accent-strong)] tabular-nums">
            {count.toLocaleString()}
          </span>
        )}
        <span className="text-[12.5px] leading-[1.35] text-[var(--wv-muted)]">{summary}</span>
      </div>
      <div className="mt-3 flex gap-[10px]">{actions}</div>
    </div>
  );
}
