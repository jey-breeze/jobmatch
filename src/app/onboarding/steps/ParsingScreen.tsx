'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { stageRows, type StageRow } from '@/lib/onboarding/parsing-rows';
import { DROP_MS, STAGE_MS, WEAVE_STAGES } from '@/lib/onboarding/weave-stages';
import type { ResumeSignal } from '@/lib/types';
import { StepChips } from '../components/StepChips';
import { ContentColumn, OnboardingCard } from '../components/chrome';

/**
 * Screen 02 — reading the résumé.
 *
 * Each weaving stage holds the slot under the heading for a beat, then falls
 * into the list below and is replaced by what that stage actually read:
 * "Measuring the Thread" drops and becomes "8 years · Healthcare". Stage i
 * always lands in row i — `weave-stages.test.ts` pins the two lists together,
 * because a drift of one would land "Squaring the Frame" on a skills row.
 *
 * What is honest here and what is not:
 *
 *   The PACE is theatre. Parsing is one model call that returns everything at
 *   once, so nothing can report which part is being read right now. The stages
 *   advance on a timer and name real work; they do not claim live progress.
 *
 *   The VALUES are real. A row lands only once the parse has returned, and it
 *   shows what was extracted or says plainly that the field was empty. Nothing
 *   is inferred to fill a slot.
 *
 * When the parse outruns the pills the rows catch up quickly rather than all
 * at once; when the pills outrun the parse (the OCR path can take 8s) the last
 * stage holds instead of looping or showing a fake bar.
 */

/** Gap between rows when the parse landed early and several drop together. */
const CATCHUP_MS = 150;

/** Beat after the final row lands, so it is read before the screen moves on. */
const SETTLE_MS = 700;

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
  const rows: StageRow[] | null = signal ? stageRows(signal) : null;
  const [stage, setStage] = useState(0);
  const [dropping, setDropping] = useState(false);
  const [landed, setLanded] = useState(0);
  const finished = useRef(false);

  const lastStage = WEAVE_STAGES.length - 1;

  // Hold the stage, then start its fall. The last stage does not fall until the
  // parse is in — otherwise the slot empties while there is still nothing to
  // put in the row it would leave behind.
  useEffect(() => {
    if (stage > lastStage) return;
    if (stage === lastStage && parsing) return;
    const hold = setTimeout(() => setDropping(true), STAGE_MS - DROP_MS);
    return () => clearTimeout(hold);
  }, [stage, lastStage, parsing]);

  // The fall lands: this stage is spent, the next one takes the slot.
  useEffect(() => {
    if (!dropping) return;
    const fall = setTimeout(() => {
      setDropping(false);
      setStage((s) => s + 1);
    }, DROP_MS);
    return () => clearTimeout(fall);
  }, [dropping]);

  // Rows follow the stages, but only as fast as real data allows.
  const target = rows ? Math.min(stage, rows.length) : 0;
  useEffect(() => {
    if (landed >= target) return;
    const t = setTimeout(() => setLanded((n) => n + 1), CATCHUP_MS);
    return () => clearTimeout(t);
  }, [landed, target]);

  // Leave once every stage has fallen and every row it left behind has landed.
  useEffect(() => {
    if (finished.current || parsing || !rows) return;
    if (stage <= lastStage || landed < rows.length) return;
    finished.current = true;
    const t = setTimeout(onDone, SETTLE_MS);
    return () => clearTimeout(t);
  }, [parsing, rows, stage, lastStage, landed, onDone]);

  const current = stage <= lastStage ? WEAVE_STAGES[stage] : null;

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

        {/*
          The slot keeps its height whether or not a pill is in it, so the row
          list below does not jump upward when the last stage falls.
        */}
        <div className="mt-6 flex h-[34px] items-center gap-[10px]" aria-live="polite">
          {current ? (
            <>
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
                className={cx(
                  'rounded-full bg-[var(--wv-accent-soft)] px-[15px] py-[7px] text-[14px] font-semibold text-[var(--wv-accent-strong)]',
                  dropping ? 'wv-pill-drop' : 'wv-pill-take',
                )}
                style={{ animationDuration: dropping ? `${DROP_MS}ms` : undefined }}
              >
                {current.label}
              </span>
              <span className="sr-only">
                Step {stage + 1} of {WEAVE_STAGES.length}: reading {current.reads}
              </span>
            </>
          ) : null}
        </div>

        <div className="mt-4 flex flex-col gap-[9px]" aria-live="polite">
          {WEAVE_STAGES.map((weaveStage, i) => (
            <Slot
              key={weaveStage.label}
              row={i < landed ? (rows?.[i] ?? null) : null}
              dropped={i < stage}
            />
          ))}
        </div>
      </ContentColumn>
    </OnboardingCard>
  );
}

/**
 * One row's worth of space, visible from the first frame.
 *
 * The empty tray is deliberate: it gives the falling pill somewhere to land.
 * With the slots invisible until filled, the pill dropped into blank page and
 * the row appeared afterwards, which read as two unrelated animations rather
 * than one hand-off. Reserving the space also keeps the list from growing
 * underneath the pill and moving the target mid-fall.
 *
 * Three states, because a dropped pill must always leave something behind:
 *
 *   waiting  — its stage still has the slot above. Empty tray.
 *   pending  — the pill landed here but the parse has not returned yet, so we
 *              have nothing true to write. A shimmer holds the place. This is
 *              the whole slow-OCR path: without it the pills fell into trays
 *              that stayed empty for seconds, which read as failure.
 *   settled  — the parse is in. Either the value, or a plain note that this
 *              field was empty. Never a guess.
 */
function Slot({ row, dropped }: { row: StageRow | null; dropped: boolean }) {
  const pending = dropped && row === null;
  const found = row !== null && row.value !== null;

  return (
    <div
      className={cx(
        'flex h-[46px] items-center gap-[11px] rounded-xl px-[15px] transition-colors duration-[260ms] ease-out',
        found ? 'bg-[var(--wv-accent-soft)]' : 'bg-[rgba(42,35,32,.04)]',
      )}
    >
      <div
        className={cx(
          'flex w-full items-center gap-[11px] transition-all duration-[260ms] ease-out',
          // globals.css handles the keyframed pill; this transform is a
          // Tailwind utility and has to opt out of motion on its own.
          'motion-reduce:transition-opacity motion-reduce:translate-y-0',
          dropped ? 'translate-y-0 opacity-100' : '-translate-y-[9px] opacity-0',
        )}
      >
        {pending ? (
          <span
            aria-hidden="true"
            className="h-3 w-[42%] animate-pulse rounded bg-[rgba(42,35,32,.1)]"
          />
        ) : row ? (
          <>
            <span
              aria-hidden="true"
              className={cx(
                'text-[13px]',
                found ? 'text-[var(--wv-accent-strong)]' : 'text-[rgba(42,35,32,.3)]',
              )}
            >
              {found ? '\u2726' : '\u2013'}
            </span>
            <span
              className={cx(
                'text-[15px]',
                found ? 'text-[var(--wv-ink)]' : 'italic text-[var(--wv-muted)]',
              )}
            >
              {found ? row.value : row.missing}
            </span>
            {found ? (
              <span className="ml-auto hidden text-[12px] text-[var(--wv-muted)] sm:inline">
                {row.provenance}
              </span>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
