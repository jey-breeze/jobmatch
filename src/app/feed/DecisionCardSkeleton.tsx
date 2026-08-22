/**
 * Loading state for the decision card.
 *
 * The chrome renders immediately and only the contents pulse, so the pane does
 * not change shape when the data lands. Pulse rather than a shimmer sweep: a
 * sweep animates left-to-right as though it were tracking progress, and the
 * detail arrives in a single response with nothing to track.
 */
export function DecisionCardSkeleton() {
  return (
    <article
      aria-busy="true"
      aria-label="Loading job"
      className="mx-auto min-h-dvh w-full rounded-none border-0 bg-surface px-[18px] py-4 md:min-h-0 md:max-w-[560px] md:rounded-2xl md:border md:border-border md:px-7 md:pb-6 md:pt-[26px] md:shadow-[0_1px_2px_rgba(42,35,32,.04),0_12px_28px_-16px_rgba(42,35,32,.18)]"
    >
      <header className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <Block className="h-5 w-[78%] rounded-md" />
          <Block className="mt-[9px] h-3 w-[56%] rounded-md" />
        </div>
        <Block className="h-[68px] w-[68px] shrink-0 rounded-full" />
      </header>

      <div className="mt-[18px] grid grid-cols-2 gap-2 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Block key={i} className="h-14 rounded-xl" />
        ))}
      </div>

      <Block className="mb-3 mt-6 h-[11px] w-[44%] rounded-md" />
      <div className="flex flex-col gap-[14px]">
        {['88%', '72%', '80%', '64%'].map((w) => (
          <Block key={w} className="h-3 rounded-md" style={{ width: w }} />
        ))}
      </div>

      <Block className="mb-3 mt-6 h-[11px] w-[30%] rounded-md" />
      <div className="grid grid-cols-1 gap-x-[18px] gap-y-2 md:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <Block key={i} className="h-[22px] rounded-md" />
        ))}
      </div>

      <div className="mt-[22px] flex gap-2 border-t border-border pt-[18px]">
        <Block className="h-[38px] w-[104px] rounded-xl" />
        <Block className="h-[38px] w-[76px] rounded-xl" />
        <Block className="h-[38px] w-[76px] rounded-xl" />
      </div>
    </article>
  );
}

/**
 * One pulsing block. The radius is passed in rather than defaulted, because a
 * default `rounded-md` and an override like `rounded-full` have equal
 * specificity — which one wins depends on Tailwind's output order, not on the
 * order they appear in the class string. The ring placeholder rendered as a
 * rounded square because of it.
 */
function Block({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`jd-skeleton bg-skeleton ${className ?? ''}`} style={style} />;
}
