'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { foundRows, type FoundRow } from '@/lib/onboarding/parsing-rows';
import { SEQUENCE_MS, STAGE_MS, WEAVE_STAGES } from '@/lib/onboarding/weave-stages';
import type { ResumeSignal } from '@/lib/types';
import { StepChips } from '../components/StepChips';
import { ContentColumn, OnboardingCard } from '../components/chrome';

/**
 * Screen 02 — reading the résumé.
 *
 * Two layers, doing different jobs:
 *
 *   The stage pill on top is PACING. Parsing is one model call that returns
 *   everything at once, so nothing can honestly report which part is being read
 *   right now. The pills give the wait shape and name the work; they do not
 *   claim live progress.
 *
 *   The rows beneath are TRUTH. Each appears only once a real value has been
 *   extracted, and a row with no backing data is never shown. That is the
 *   screen's promise — "here is what we read" — and the confirmation step that
 *   follows depends on it.
 *
 * Advancing waits on BOTH the sequence finishing and the parse landing, so a
 * fast parse never cuts the pills off mid-way and a slow one (the OCR path can
 * take 8s) holds on the last stage rather than looping or showing a bar.
 */

const ROW_STAGGER_MS = 110;

export function ParsingScreen({
  fileName,
  signal,
  parsing,
  onDone,
}: {
  fileName: string;
  signal: ResumeSignal | null;
  /** True while the parse is still in flight. */
  parsing: boolean;
  onDone: () => void;
}) {
  const rows: FoundRow[] = signal ? foundRows(signal) : [];
  const [stage, setStage] = useState(0);
  const [revealed, setRevealed] = useState(0);
  const finished = useRef(false);

  // Advance the stage pills on a fixed cadence, stopping on the last one.
  useEffect(() => {
    if (stage >= WEAVE_STAGES.length - 1) return;
    const t = setTimeout(() => setStage((s) => s + 1), STAGE_MS);
    return () => clearTimeout(t);
  }, [stage]);

  // Reveal rows as they become available, staggered so they thread in.
  useEffect(() => {
    if (revealed >= rows.length) return;
    const t = setTimeout(() => setRevealed((n) => n + 1), ROW_STAGGER_MS);
    return () => clearTimeout(t);
  }, [revealed, rows.length]);

  // Leave only once the sequence has played AND the parse has landed.
  useEffect(() => {
    if (finished.current || parsing) return;
    finished.current = true;
    const elapsedFloor = setTimeout(onDone, SEQUENCE_MS);
    return () => clearTimeout(elapsedFloor);
  }, [parsing, onDone]);

  const current = WEAVE_STAGES[stage];

  return (
    <OnboardingCard>
      <ContentColumn>
        <StepChips current={1} />

        <h1 className="m-0 text-[30px] font-bold leading-[1.15] tracking-[-0.01em] text-[var(--wv-ink)] md:text-[34px]">
          Reading your r&eacute;sum&eacute;&hellip;
        </h1>
        <p className="mt-1.5 truncate text-[13.5px] text-[var(--wv-muted)]" title={fileName}>
          {fileName}
        </p>

        {/* Stage pill — pacing, and deliberately worded as what we're doing. */}
        <div className="mt-6 flex items-center gap-[10px]" aria-live="polite">
          <span className="flex shrink-0 gap-[5px]" aria-hidden="true">
            {[0, 0.2, 0.4].map((delay) => (
              <span
                key={delay}
                className="wv-dot h-[7px] w-[7px] rounded-full bg-[var(--wv-accent)]"
                style={{ animationDelay: `${delay}s` }}
              />
            ))}
          </span>
          <span
            key={current.label}
            className="wv-enter rounded-full bg-[var(--wv-accent-soft)] px-[15px] py-[7px] text-[14px] font-semibold text-[var(--wv-accent-strong)]"
          >
            {current.label}
          </span>
          <span className="sr-only">
            Step {stage + 1} of {WEAVE_STAGES.length}: reading {current.reads}
          </span>
        </div>

        <div className="mt-5 flex flex-col gap-[9px]" aria-live="polite">
          {rows.length === 0
            ? Array.from({ length: 4 }, (_, i) => <PlaceholderRow key={i} index={i} />)
            : rows.map((row, i) => (
                <Row key={row.value} row={row} landed={i < revealed} />
              ))}
        </div>
      </ContentColumn>
    </OnboardingCard>
  );
}

function Row({ row, landed }: { row: FoundRow; landed: boolean }) {
  return (
    <div
      className={cx(
        'flex items-center gap-[11px] rounded-xl bg-[var(--wv-accent-soft)] px-[15px] py-[13px] transition-all duration-[240ms] ease-out',
        landed ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0',
      )}
    >
      <span aria-hidden="true" className="text-[13px] text-[var(--wv-accent-strong)]">
        &#10022;
      </span>
      <span className="text-[15px] text-[var(--wv-ink)]">{row.value}</span>
      <span className="ml-auto hidden text-[12px] text-[var(--wv-muted)] sm:inline">
        {row.provenance}
      </span>
    </div>
  );
}

/** Shown before the parse returns, so the sequence starts immediately. */
function PlaceholderRow({ index }: { index: number }) {
  return (
    <div
      className="flex items-center gap-[11px] rounded-xl bg-[rgba(42,35,32,.04)] px-[15px] py-[13px]"
      aria-hidden="true"
    >
      <span className="h-[7px] w-[7px] rounded-full bg-[rgba(42,35,32,.15)]" />
      <span
        className="h-3 animate-pulse rounded bg-[rgba(42,35,32,.08)]"
        style={{ width: `${58 - index * 9}%` }}
      />
    </div>
  );
}
