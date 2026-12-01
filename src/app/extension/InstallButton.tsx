'use client';

import { useSyncExternalStore } from 'react';
import { installTarget, storeFor, type InstallTarget, type StoreUrls } from '@/lib/ext/browser-label';

const noSubscription = () => () => {};

/**
 * The extension page's install button, for the browser the page is open in:
 * Add to Chrome (Brave, Arc and the other Chrome-based browsers install from
 * the Chrome Web Store too), Add to Edge or Add to Firefox when that store's
 * listing exists, and a plain note where there's nothing to install yet. The
 * server can't see the browser, so it renders the neutral note first.
 */
export function InstallButton({ stores }: { stores: StoreUrls }) {
  const target = useSyncExternalStore<InstallTarget | null>(
    noSubscription,
    () => installTarget(navigator.userAgent),
    () => null,
  );
  const store = storeFor(target, stores);

  if (store) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <a
          href={store.url}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-[11px] bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-[20px] py-[11px] text-[14.5px] font-bold text-accent-fg shadow-[0_1px_2px_rgba(42,35,32,.15)] transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          {store.label}
        </a>
        <span className="text-[12.5px] text-muted">Free. Opens the store in a new tab.</span>
      </div>
    );
  }

  const note = (() => {
    switch (target) {
      case null:
        return null;
      case 'mobile':
        return 'Browser extensions need a computer. Open Weavio on your laptop or desktop in Chrome, Edge, Brave or Arc to add it.';
      case 'safari':
        return 'The extension works in Chrome, Edge, Brave and Arc. A Safari version is on the way.';
      case 'firefox':
        return 'The Firefox version isn’t in Firefox Add-ons yet. For now the extension works in Chrome, Edge, Brave and Arc.';
      default:
        return 'Coming soon to the Chrome Web Store. We’ll put the button right here when it’s live.';
    }
  })();

  return note ? (
    <p className="m-0 max-w-[52ch] rounded-[11px] border border-dashed border-border-strong bg-surface px-[14px] py-[10px] text-[13px] text-muted [text-wrap:pretty]">
      {note}
    </p>
  ) : (
    <div className="h-[44px]" aria-hidden="true" />
  );
}
