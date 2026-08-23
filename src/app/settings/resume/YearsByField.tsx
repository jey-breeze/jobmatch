"use client";

import { ZoneBubble } from "@/components/ZoneBubble";
import { Stepper } from "@/components/form/Stepper";
import { FieldCombobox } from "@/components/form/FieldCombobox";
import { cx } from "@/components/ui";
import {
  AREA_LABELS,
  EXPERIENCE_AREAS,
  type ExperienceArea,
} from "@/lib/experience-areas";
import type { ExperienceArea as AreaYears } from "@/lib/types";

const OPTIONS = EXPERIENCE_AREAS.map((value) => ({
  value,
  label: AREA_LABELS[value],
}));

/**
 * Years split by kind of work.
 *
 * This is the field that answers a posting asking for "3 years in finance",
 * and the whole reason the app can tell a career changer from someone with a
 * decade in the field. It earns the space.
 *
 * A row per field, each with a stepper: the values are small integers changed
 * by one or two, so a free number input meant a keyboard target per row and a
 * select meant a forty-item dropdown per row. The field name gets the flexible
 * width and the stepper is fixed beside it, so a long label ellipses instead
 * of pushing the control off the row.
 */
export function YearsByField({
  areas,
  totalYears,
  onChange,
}: {
  areas: AreaYears[];
  /** Career total, for the sum check. Null when the résumé states none. */
  totalYears: number | null;
  onChange: (next: AreaYears[]) => void;
}) {
  const sum = areas.reduce((n, a) => n + a.years, 0);
  // A mismatch is usually somebody mid-edit, so it is a note, never a block.
  const mismatch =
    totalYears !== null && areas.length > 0 && sum !== totalYears;

  return (
    <ZoneBubble
      label="Years by field"
      count={
        totalYears === null ? undefined : (
          <span
            className={cx(
              "text-[12.5px] font-semibold tabular-nums",
              mismatch ? "text-warn-ink" : "text-muted",
            )}
          >
            sums to {sum} of {totalYears}
          </span>
        )
      }
    >
      {areas.length === 0 ? (
        <p className="m-0 rounded-[10px] border border-dashed border-border px-3 py-5 text-center text-[12.5px] text-muted">
          No fields yet — add one below.
        </p>
      ) : (
        areas.map((entry, index) => (
          <div
            key={entry.area}
            className={cx(
              "rounded-[11px] border border-border bg-surface px-[15px] py-[13px] shadow-[0_1px_2px_rgba(60,40,20,.05)]",
              // Below 560px the stepper grows to 44px targets and the field
              // name has nothing left, so the row becomes two. No swipe
              // gesture: the handoff flags it as undesigned, and an invisible
              // affordance is worse than a visible button.
              "flex flex-col items-stretch gap-2 min-[560px]:flex-row min-[560px]:items-center min-[560px]:gap-2.5",
            )}
          >
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
              {AREA_LABELS[entry.area as ExperienceArea] ?? entry.area}
            </span>

            {/* `contents` above 560px so the stepper and remove sit directly in
                the row's flex line; below it they share a second line. */}
            <div className="flex items-center gap-2.5 min-[560px]:contents">
              <Stepper
                value={entry.years}
                label={`years in ${AREA_LABELS[entry.area as ExperienceArea] ?? entry.area}`}
                onChange={(years) => {
                  const next = [...areas];
                  next[index] = { ...entry, years };
                  onChange(next);
                }}
              />

              <button
                type="button"
                onClick={() => onChange(areas.filter((_, i) => i !== index))}
                aria-label={`Remove ${AREA_LABELS[entry.area as ExperienceArea] ?? entry.area}`}
                className={cx(
                  "shrink-0 rounded-md px-2 py-2 text-[15px] leading-none text-muted transition",
                  "hover:bg-bad-bg hover:text-bad-ink",
                  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                )}
              >
                <span aria-hidden="true">&times;</span>
              </button>
            </div>
          </div>
        ))
      )}

      <FieldCombobox
        options={OPTIONS}
        used={areas.map((a) => a.area)}
        onSelect={(area) => onChange([...areas, { area, years: 1 }])}
      />

      {mismatch ? (
        <p className="m-0 rounded-[10px] border border-warn-line bg-warn-bg px-3 py-2 text-[11.5px] text-warn-ink">
          Your fields add to {sum} years but total experience says {totalYears}.
          Fine to save, just double-check the split.
        </p>
      ) : (
        <p className="m-0 px-[3px] text-[11.5px] text-muted">
          Lets a job asking for &ldquo;3 years in finance&rdquo; be answered.
          Split from your dated roles.
        </p>
      )}
    </ZoneBubble>
  );
}
