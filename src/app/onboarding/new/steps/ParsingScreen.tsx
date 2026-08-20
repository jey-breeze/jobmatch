'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { foundRows, parsingHeadline, type FoundRow } from '@/lib/onboarding/parsing-rows';
import type { ResumeSignal } from '@/lib/types';
import { WeavingMark, strandCaption } from '../components/WeavingMark';

/**
 * Screen 02 — Parsing. The product's best moment, per the handoff: extraction
 * should feel like the product working, not like a spinner.
 *
 * There is no spinner and no percentage anywhere. Progress is expressed as the
 * mark weaving one strand per row read, and rows threading in along the 45°
 * weave axis. If the parse outruns the animation the sequence holds on the
 * last row rather than introducing a progress bar.
 *
 * Two clocks run here and they are deliberately independent:
 *   - the reveal animation (90ms per row, ~1.1s total)
 *   - the actual server parse, which may finish before or after it
 * Advance happens when BOTH are done, so a fast parse never cuts the animation
 * short and a slow one never leaves the user staring at a finished animation.
 */

const ROW_STAGGER_MS = 90;
const ROW_ANIM_MS = 240;
/** Beat on the final row before advancing, so it can be read. */
const SETTLE_MS = 420;

export function ParsingScreen({
  fileName,
  signal,
  failed,
  onDone,
}: {
  fileName: string;
  /** Null until the server parse returns. */
  signal: ResumeSignal | null;
  /** True once the parse has failed — the caller shows the failure screen. */
  failed: boolean;
  onDone: () => void;
}) {
  // Rows are only known once parsing returns. Until then we reveal
  // placeholders so the sequence starts immediately rather than after a wait.
  const rows: FoundRow[] = signal ? foundRows(signal) : [];
  const total = Math.max(rows.length, 3);

  const [revealed, setRevealed] = useState(0);
  const doneRef = useRef(false);

  // Reveal one row at a time. This runs off the row count, so it restarts
  // cleanly if rows arrive after the sequence began.
  useEffect(() => {
    if (revealed >= total) return;
    const t = setTimeout(() => setRevealed((n) => n + 1), ROW_STAGGER_MS);
    return () => clearTimeout(t);
  }, [revealed, total]);

  // Advance only when the reveal has caught up AND the parse has landed.
  useEffect(() => {
    if (doneRef.current) return;
    if (failed) return;
    if (!signal) return;
    if (revealed < rows.length) return;

    doneRef.current = true;
    const t = setTimeout(onDone, ROW_ANIM_MS + SETTLE_MS);
    return () => clearTimeout(t);
  }, [signal, failed, revealed, rows.length, onDone]);

  const strands = Math.min(4, revealed);

  return (
    <div className="wv-ink-bg wv-card mx-auto flex min-h-dvh w-full max-w-[1000px] flex-col overflow-hidden rounded-none md:min-h-[560px] md:flex-row md:rounded-2xl">
      <div className="flex min-w-0 flex-1 flex-col px-[22px] py-8 text-[var(--wv-on-dark)] md:px-10 md:py-10">
        <div className="mb-[26px] flex items-center gap-[10px]">
          <span className="truncate text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--wv-on-dark-soft)]">
            Reading {fileName}
          </span>
          <span className="ml-1.5 flex shrink-0 gap-[5px]" aria-hidden="true">
            {[0, 0.2, 0.4].map((delay) => (
              <span
                key={delay}
                className="wv-dot h-1.5 w-1.5 rounded-full bg-[var(--wv-on-dark-accent)]"
                style={{ animationDelay: `${delay}s` }}
              />
            ))}
          </span>
        </div>

        <div className="mb-[26px] max-w-[26ch] text-[28px] font-normal leading-[1.12] md:text-[36px]">
          {parsingHeadline(signal?.years_experience ?? null)}
        </div>

        <div className="flex max-w-[460px] flex-col gap-[9px]" aria-live="polite">
          {rows.length === 0
            ? // Pre-parse: placeholder rows so the sequence starts at once.
              Array.from({ length: 3 }, (_, i) => <PlaceholderRow key={i} index={i} />)
            : rows.map((row, i) => (
                <Row key={row.value} row={row} landed={i < revealed} />
              ))}
        </div>
      </div>

      <div
        className="flex w-full shrink-0 flex-col items-center justify-center gap-[18px] border-t px-6 py-8 md:w-72 md:border-l md:border-t-0 md:py-[26px]"
        style={{ borderColor: 'rgba(245,237,230,.12)' }}
      >
        <WeavingMark size={132} strands={strands} />
        <div className="text-center font-mono text-[11.5px] leading-[1.5] text-[rgba(242,180,140,.6)]">
          {strandCaption(strands)}
        </div>
      </div>
    </div>
  );
}

function Row({ row, landed }: { row: FoundRow; landed: boolean }) {
  return (
    <div
      className={cx(
        'flex items-center gap-[11px] rounded-[11px] px-[15px] py-3',
        landed ? 'wv-thread' : '',
      )}
      style={{
        // No animationDelay here. The reveal timer already staggers rows by
        // ROW_STAGGER_MS, so a CSS delay on top would stagger twice — each row
        // then sat at opacity 0 (animation-fill-mode: both) through a delay
        // that started only once it had already been revealed, leaving a
        // visible hole in the list.
        // Rows still landing sit at 5% background with dimmed text, per spec.
        background: landed ? 'rgba(245,237,230,.09)' : 'rgba(245,237,230,.05)',
        color: landed ? 'var(--wv-on-dark)' : 'rgba(245,237,230,.5)',
      }}
    >
      <span
        aria-hidden="true"
        className="text-[13px]"
        style={{ color: landed ? 'var(--wv-on-dark-soft)' : 'rgba(245,237,230,.5)' }}
      >
        ✦
      </span>
      <span className="min-w-0 flex-1 truncate text-[14.5px]">{row.value}</span>
      <span
        className="shrink-0 text-[12px]"
        style={{ color: landed ? 'rgba(242,180,140,.7)' : 'rgba(245,237,230,.3)' }}
      >
        {landed ? row.provenance : 'landing…'}
      </span>
    </div>
  );
}

/** Shown only before the parse returns; carries no claim about content. */
function PlaceholderRow({ index }: { index: number }) {
  return (
    <div
      className="flex items-center gap-[11px] rounded-[11px] px-[15px] py-3"
      style={{ background: 'rgba(245,237,230,.05)', color: 'rgba(245,237,230,.3)' }}
    >
      <span aria-hidden="true" className="text-[13px]">
        ✦
      </span>
      <span
        className="h-[10px] flex-1 rounded"
        style={{ background: 'rgba(245,237,230,.12)', maxWidth: `${70 - index * 12}%` }}
      />
      <span className="shrink-0 text-[12px]">landing…</span>
    </div>
  );
}
