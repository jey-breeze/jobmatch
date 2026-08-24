'use client';

import { cx } from '@/components/ui';

/**
 * A brief confirmation of something that already happened. Slides up on mount
 * and holds; NetworkView clears it after ~2.1s. Keyed by `nonce` upstream so
 * an identical message re-mounts and replays. Under reduced motion it appears
 * without the slide but still shows — the message is the point.
 *
 * Stateless on purpose: the entrance is a CSS keyframe on mount, so there is no
 * effect toggling visibility (which cascades renders and the lint rule blocks).
 */
export function Toast({ message }: { message: string | null }) {
  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4"
    >
      <div
        className={cx(
          'rounded-[10px] bg-foreground px-[18px] py-2.5 text-[13px] font-medium text-surface',
          'shadow-[0_12px_34px_rgba(60,40,20,.18)]',
          'motion-safe:animate-[wv-toast-in_220ms_ease-out]',
        )}
      >
        {message}
      </div>
    </div>
  );
}
