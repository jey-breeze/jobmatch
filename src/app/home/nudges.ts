/**
 * Which suggestion Home shows below Today's queue: at most one at a time, so
 * Home never stacks banners. The extension comes first, since it's an action
 * with a button; dream companies wait until it's installed, dismissed, or
 * can't be offered in this browser. Pure, so the order is tested.
 */
export type HomeNudge = 'extension' | 'dream' | null;

export function pickNudge(input: {
  /** An install button exists for this browser, and no browser is connected yet. */
  extensionOffered: boolean;
  extensionDismissed: boolean;
  /** No dream companies yet, a few days in (load.ts). */
  dreamDue: boolean;
  dreamDismissed: boolean;
}): HomeNudge {
  if (input.extensionOffered && !input.extensionDismissed) return 'extension';
  if (input.dreamDue && !input.dreamDismissed) return 'dream';
  return null;
}

/** "Not now", remembered in this browser. Keys keep the old "weave" name on purpose. */
export const NUDGE_DISMISSED_KEYS = {
  extension: 'weave:extension-banner-dismissed',
  dream: 'weave:dream-nudge-dismissed',
} as const;
