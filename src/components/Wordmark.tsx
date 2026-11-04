import { cx } from '@/components/ui';

/**
 * The WEAVIO wordmark: Chewy, all caps, with the V in the brand gradient
 * (red at the top to orange at the bottom). The other letters inherit the text
 * color, so it reads in light and dark themes. Size it with a text-* class.
 *
 * Screen readers get "Weavio" once instead of six letters.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx('font-wordmark leading-none tracking-[0.02em]', className)}>
      <span aria-hidden="true">
        WEA
        <span className="bg-[linear-gradient(180deg,#ff3131,#ff914d)] bg-clip-text text-transparent">V</span>
        IO
      </span>
      <span className="sr-only">Weavio</span>
    </span>
  );
}
