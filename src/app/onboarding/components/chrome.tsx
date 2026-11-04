import type { ReactNode } from 'react';
import { WeaveMark } from '@/components/WeaveMark';
import { Wordmark } from '@/components/Wordmark';
import { cx } from '@/components/ui';

/**
 * Chrome shared by every onboarding screen: the card, its header row, the
 * step indicator, and the footer button pair.
 *
 * These are restyled wrappers, not new primitives — the handoff asks that
 * where an equivalent exists it be reused and restyled to these tokens. The
 * buttons deliberately do NOT use `@/components/ui`'s Button: that one carries
 * the app's clay *gradient*, while the onboarding spec calls for a flat
 * --wv-accent-strong fill at radius 11. Same shape, different fill.
 */

/**
 * The 1000px split card: flexible content column + fixed 288px live panel.
 *
 * At <=820px the handoff calls for a single column with the panel as a sticky
 * bottom bar, so the row becomes a column, the card goes full-bleed and
 * full-height, and the bar (rendered last) settles beneath the content.
 */
export function OnboardingCard({ children }: { children: ReactNode }) {
  return (
    <div
      className={cx(
        'wv-onb mx-auto flex w-full max-w-[1000px] flex-col overflow-hidden',
        'min-h-dvh rounded-none',
        'md:wv-card md:min-h-[560px] md:flex-row md:rounded-2xl',
      )}
      style={{ background: 'var(--wv-bg)' }}
    >
      {children}
    </div>
  );
}

/** Left-hand content column; on mobile it takes the space above the bar. */
export function ContentColumn({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col px-[22px] pb-6 pt-5 md:px-10 md:pb-8 md:pt-[38px]">
      {children}
    </div>
  );
}

/**
 * Screen 01's header: mark + wordmark + right-aligned step/time note.
 *
 * `note` is the full desktop string; `shortNote` replaces it below md, where
 * the handoff compresses the header — the full string wraps onto four lines at
 * 375px and shoves the headline down the page.
 */
export function BrandHeader({ note, shortNote }: { note: string; shortNote: string }) {
  return (
    <div className="mb-5 flex items-center gap-[10px] md:mb-[26px]">
      <WeaveMark size={26} className="shrink-0" />
      <Wordmark className="text-[26px] text-[var(--wv-ink)]" />
      <span className="ml-auto shrink-0 whitespace-nowrap text-[12.5px] font-medium text-[rgba(42,35,32,.5)] md:text-[13px]">
        <span className="md:hidden">{shortNote}</span>
        <span className="hidden md:inline">{note}</span>
      </span>
    </div>
  );
}

/** Display heading. 40px on screen 01, 36px on the question screens. */
export function ScreenTitle({
  children,
  size = 36,
}: {
  children: ReactNode;
  size?: 40 | 36;
}) {
  return (
    <h1
      className={cx(
        'm-0 font-normal tracking-[-0.015em] text-[var(--wv-ink)]',
        size === 40 ? 'text-[32px] leading-[1.1] md:text-[40px]' : 'text-[30px] leading-[1.1] md:text-[36px]',
      )}
    >
      {children}
    </h1>
  );
}

export function ScreenBody({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <p
      className={cx(
        'mt-2 text-[15px] leading-[1.55] text-[var(--wv-muted)]',
        wide ? '' : 'max-w-[48ch]',
      )}
    >
      {children}
    </p>
  );
}

/** Primary action — flat accent-strong fill, radius 11, disabled per spec. */
export function PrimaryButton({
  children,
  disabled,
  onClick,
  type = 'button',
  className,
}: {
  children: ReactNode;
  disabled?: boolean;
  onClick?: () => void;
  type?: 'button' | 'submit';
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        'rounded-[11px] px-[26px] py-[13px] text-[15px] font-bold transition-colors duration-150',
        disabled
          ? 'cursor-not-allowed bg-[rgba(42,35,32,.1)] text-[rgba(42,35,32,.4)]'
          : 'bg-[var(--wv-accent-strong)] text-white hover:bg-[var(--wv-accent-press)]',
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Ghost action — outlined, used for Back. */
export function GhostButton({
  children,
  onClick,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'rounded-[11px] border px-5 py-3 text-[15px] font-medium text-[var(--wv-ink)] transition-colors duration-150 hover:bg-[rgba(42,35,32,.05)]',
        className,
      )}
      style={{ borderColor: 'rgba(42,35,32,.2)' }}
    >
      {children}
    </button>
  );
}

/** Underlined text link used for the low-emphasis escape hatches. */
export function TextLink({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-[14px] font-medium text-[var(--wv-muted)] underline transition-colors duration-150 hover:text-[var(--wv-ink)]"
    >
      {children}
    </button>
  );
}

/**
 * Footer row, pinned to the bottom of the content column.
 *
 * Desktop only by default: below md the sticky LiveBar carries the Back/primary
 * pair, so rendering them here too would duplicate the primary action.
 */
export function FooterRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('mt-auto hidden items-center gap-[14px] pt-7 md:flex', className)}>
      {children}
    </div>
  );
}
