/**
 * The five stages shown while a résumé is being read.
 *
 * Named for the steps of setting up a loom, because that is the brand — and
 * because generic "Analyzing…" copy tells the user nothing about what the
 * product is doing for them.
 *
 * These are PACING, not live progress. Parsing is a single model call that
 * returns everything at once, so nothing can report "now reading skills". The
 * stages advance on a timer to give the wait shape; the rows beneath them are
 * the honest part, appearing only once real values have been extracted. Each
 * stage still names a real thing we pull out, so the sequence describes the
 * work even though it cannot narrate it.
 */

export interface WeaveStage {
  label: string;
  /** What this stage corresponds to in the extracted signal. */
  reads: string;
}

export const WEAVE_STAGES: WeaveStage[] = [
  { label: 'Measuring the Thread', reads: 'years of experience' },
  { label: 'Tracing the Pattern', reads: 'titles and seniority' },
  { label: 'Sorting the Colors', reads: 'industries' },
  { label: 'Squaring the Frame', reads: 'location' },
  { label: 'Tying it Off', reads: 'skills' },
];

/**
 * How long each stage owns the slot, drop included.
 *
 * The stage holds for STAGE_MS - DROP_MS, then spends DROP_MS falling into its
 * row. One second per stage is deliberately unhurried: at 600ms the labels went
 * by faster than they could be read, which defeats the point of naming them.
 */
export const STAGE_MS = 1000;

/** The fall itself. Long enough to track, short enough not to stall. */
export const DROP_MS = 260;

/**
 * The full sequence runs in 5s. The screen advances when the stages have
 * finished AND the parse has landed, so a fast parse never cuts the sequence
 * off mid-way and a slow one holds on the last stage rather than looping or
 * showing a progress bar.
 */
export const SEQUENCE_MS = WEAVE_STAGES.length * STAGE_MS;
