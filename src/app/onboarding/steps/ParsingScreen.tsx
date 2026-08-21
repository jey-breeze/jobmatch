'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { STAGE_MS, WEAVE_STAGES } from '@/lib/onboarding/weave-stages';
import { StepChips } from '../components/StepChips';
import { ContentColumn, OnboardingCard } from '../components/chrome';

/**
 * Screen 02 — reading the résumé.
 *
 * Five trays, one per weaving stage, filling in order. The stage that owns the
 * moment shows three pulsing dots beside its name; when the next one takes
 * over, the dots become a check. Trays ahead of it are empty until their turn.
 *
 * Nothing the parse extracted is shown here. An earlier pass read the values
 * back on this screen, which put the user in a reviewing frame of mind one
 * screen before screen 03 asks them to actually review — and made a wait into
 * something to proofread. This screen's only job is the wait.
 *
 * The sequence is PACING, not progress. Parsing is a single model call that
 * returns everything at once, so nothing can report that skills are being read
 * right now. The stages advance on a timer and name real work; the last one
 * holds its dots until the parse actually lands, so the final check is the one
 * honest beat in the sequence — it means the résumé is genuinely read.
 */

/** Beat after the last check lands, so it registers before the screen moves. */
const SETTLE_MS = 700;

export function ParsingScreen({
  fileName,
  parsing,
  onDone,
}: {
  fileName: string;
  /** True while the parse is still in flight. */
  parsing: boolean;
  onDone: () => void;
}) {
  const [active, setActive] = useState(0);
  const finished = useRef(false);
  const lastStage = WEAVE_STAGES.length - 1;

  // Advance on the clock, except at the end: the last stage keeps its dots
  // until the parse returns. Checking it early would claim the résumé was read
  // while the model was still reading it — and on the OCR path that is seconds
  // of a finished-looking screen that is not finished.
  useEffect(() => {
    if (active > lastStage) return;
    if (active === lastStage && parsing) return;
    const t = setTimeout(() => setActive((n) => n + 1), STAGE_MS);
    return () => clearTimeout(t);
  }, [active, lastStage, parsing]);

  useEffect(() => {
    if (finished.current || parsing || active <= lastStage) return;
    finished.current = true;
    const t = setTimeout(onDone, SETTLE_MS);
    return () => clearTimeout(t);
  }, [parsing, active, lastStage, onDone]);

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

        <div className="mt-7 flex flex-col gap-[9px]">
          {WEAVE_STAGES.map((stage, i) => (
            <StageTray
              key={stage.label}
              label={stage.label}
              state={i < active ? 'done' : i === active ? 'active' : 'waiting'}
            />
          ))}
        </div>

        {/*
          One polite announcement rather than five live rows: a screen reader
          hearing every tray change is noise, and the trays are decorative
          restatements of the same fact.
        */}
        <p className="sr-only" aria-live="polite">
          {active > lastStage
            ? 'Finished reading your résumé.'
            : `Step ${active + 1} of ${WEAVE_STAGES.length}: ${WEAVE_STAGES[active].label}.`}
        </p>
      </ContentColumn>
    </OnboardingCard>
  );
}

type TrayState = 'waiting' | 'active' | 'done';

/**
 * One stage's tray.
 *
 * All five are on screen from the first frame so the list never reflows —
 * filling them in place reads as progress through a known set, where growing
 * the list reads as work being discovered as it goes.
 */
function StageTray({ label, state }: { label: string; state: TrayState }) {
  const filled = state !== 'waiting';

  return (
    <div
      className={cx(
        'flex h-[46px] items-center gap-[11px] rounded-xl px-[15px] transition-colors duration-300 ease-out',
        filled ? 'bg-[var(--wv-accent-soft)]' : 'bg-[rgba(42,35,32,.04)]',
      )}
    >
      {/* Fixed-width marker so the label does not shift when dots become a check. */}
      <span className="flex w-[29px] shrink-0 items-center" aria-hidden="true">
        {state === 'active' ? (
          <span className="wv-enter flex gap-[5px]">
            {[0, 0.2, 0.4].map((delay) => (
              <span
                key={delay}
                className="wv-dot h-[7px] w-[7px] rounded-full bg-[var(--wv-accent)]"
                style={{ animationDelay: `${delay}s` }}
              />
            ))}
          </span>
        ) : state === 'done' ? (
          <span className="wv-check text-[15px] font-bold text-[var(--wv-accent-strong)]">
            &#10003;
          </span>
        ) : null}
      </span>

      <span
        className={cx(
          'text-[15px] transition-opacity duration-300 ease-out',
          state === 'waiting' ? 'opacity-0' : 'opacity-100',
          state === 'done' ? 'text-[var(--wv-muted)]' : 'text-[var(--wv-ink)]',
        )}
      >
        {label}
      </span>
    </div>
  );
}
