'use client';

import { useState, useSyncExternalStore } from 'react';
import { installTarget, storeFor, type InstallTarget, type StoreUrls } from '@/lib/ext/browser-label';
import { DreamNudge } from './DreamNudge';
import { ExtensionBanner } from './ExtensionBanner';
import { NUDGE_DISMISSED_KEYS, pickNudge } from './nudges';

const noSubscription = () => () => {};

function dismissed(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    // Storage blocked (private window, site data off): treat it as not dismissed.
    return false;
  }
}

function remember(key: string) {
  try {
    window.localStorage.setItem(key, '1');
  } catch {
    // Hidden for this visit only; nothing else to do.
  }
}

/**
 * The one suggestion Home shows below Today's queue (see nudges.ts). The
 * browser and the "Not now" choices are only known in the browser, so the
 * server renders nothing here and this fills it in.
 */
export function HomeNudges({
  extension,
  dream,
  stores,
}: {
  /** No browser connected yet, and a store listing exists. */
  extension: boolean;
  /** No dream companies yet, a few days in. */
  dream: boolean;
  stores: StoreUrls;
}) {
  const target = useSyncExternalStore<InstallTarget | null>(
    noSubscription,
    () => installTarget(navigator.userAgent),
    () => null,
  );
  // The server snapshot says "dismissed", so nothing renders before the browser answers.
  const extensionDismissed = useSyncExternalStore(noSubscription, () => dismissed(NUDGE_DISMISSED_KEYS.extension), () => true);
  const dreamDismissed = useSyncExternalStore(noSubscription, () => dismissed(NUDGE_DISMISSED_KEYS.dream), () => true);
  const [closed, setClosed] = useState(false);
  if (closed) return null;

  // Phones, Safari and browsers with no listing get no button, so no banner.
  const store = extension ? storeFor(target, stores) : null;
  const nudge = pickNudge({
    extensionOffered: store !== null,
    extensionDismissed,
    dreamDue: dream,
    dreamDismissed,
  });

  if (nudge === 'extension' && store) {
    return (
      <ExtensionBanner
        store={store}
        onNotNow={() => {
          remember(NUDGE_DISMISSED_KEYS.extension);
          setClosed(true);
        }}
      />
    );
  }
  if (nudge === 'dream') {
    return (
      <DreamNudge
        onNotNow={() => {
          remember(NUDGE_DISMISSED_KEYS.dream);
          setClosed(true);
        }}
      />
    );
  }
  return null;
}
