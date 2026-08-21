import { cx } from '@/components/ui';

/**
 * The six-step progress chips across the top of every onboarding screen.
 *
 * Replaces the diamond row: the chips name each step, so someone landing
 * mid-flow can see where they are and what is still ahead rather than counting
 * shapes.
 */
const STEPS = ['Start', 'Confirm', 'Intent', 'Taste', 'Refine', 'Ready'] as const;

export function StepChips({ current }: { current: number }) {
  return (
    <nav
      className="mb-7 flex flex-wrap items-center gap-2"
      aria-label={`Step ${current} of ${STEPS.length}`}
    >
      {STEPS.map((label, i) => {
        const step = i + 1;
        const active = step === current;
        return (
          <span
            key={label}
            aria-current={active ? 'step' : undefined}
            className={cx(
              'rounded-full px-[14px] py-[7px] text-[13.5px] font-medium transition-colors duration-150',
              active
                ? 'bg-[var(--wv-accent-strong)] font-semibold text-white'
                : 'bg-[rgba(42,35,32,.06)] text-[var(--wv-muted)]',
            )}
          >
            {step}. {label}
          </span>
        );
      })}
    </nav>
  );
}
