/**
 * Step indicator: a row of diamonds in three weights, echoing the mark.
 *
 *   filled  — steps already answered
 *   outline — the step you're on
 *   hairline— still to come
 *
 * The handoff asks for the brand mark at three weights as the progress
 * language, rather than a numbered bar. Steps are 1-indexed.
 */
export function StepDiamonds({
  step,
  total = 6,
  label,
}: {
  step: number;
  total?: number;
  label: string;
}) {
  return (
    <div className="mb-[22px] flex items-center gap-2">
      {Array.from({ length: total }, (_, i) => {
        const n = i + 1;
        if (n < step) return <FilledDiamond key={n} />;
        if (n === step) return <OutlineDiamond key={n} />;
        return <HairlineDiamond key={n} />;
      })}
      <span className="ml-2 text-[13px] font-medium text-[var(--wv-muted)]">{label}</span>
    </div>
  );
}

function FilledDiamond() {
  return (
    <svg width="13" height="13" viewBox="0 0 120 120" aria-hidden="true">
      <g transform="rotate(45 60 60)">
        <rect x="30" y="30" width="60" height="60" rx="14" fill="var(--wv-accent-strong)" />
      </g>
    </svg>
  );
}

function OutlineDiamond() {
  return (
    <svg width="15" height="15" viewBox="0 0 120 120" aria-hidden="true">
      <g transform="rotate(45 60 60)">
        <rect
          x="26"
          y="26"
          width="68"
          height="68"
          rx="16"
          fill="none"
          stroke="var(--wv-accent-strong)"
          strokeWidth="16"
        />
      </g>
    </svg>
  );
}

function HairlineDiamond() {
  return (
    <span
      aria-hidden="true"
      className="h-[11px] w-[11px] rotate-45"
      style={{ border: '1.5px solid rgba(42,35,32,.22)' }}
    />
  );
}
