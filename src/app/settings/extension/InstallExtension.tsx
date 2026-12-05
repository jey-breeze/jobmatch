'use client';

import { useSyncExternalStore } from 'react';
import { installTarget, storeFor, type InstallTarget, type StoreUrls } from '@/lib/ext/browser-label';

/**
 * Where to get the extension, for the browser this page is open in: an Add to
 * Chrome, Add to Edge or Add to Firefox button for the store that serves it,
 * or a plain note where no listing exists yet. The server can't know the
 * browser, so it renders the neutral state and the client fills it in.
 */

const noSubscription = () => () => {};
export function InstallExtension({ stores }: { stores: StoreUrls }) {
  const target = useSyncExternalStore<InstallTarget | null>(
    noSubscription,
    () => installTarget(navigator.userAgent),
    () => null,
  );
  const store = storeFor(target, stores);

  const note = (() => {
    switch (target) {
      case 'mobile':
        return 'Browser extensions need a desktop browser. Open Weavio on your computer in Chrome, Edge, Firefox, Brave or Arc.';
      case 'safari':
        return 'The extension works in Chrome, Edge, Firefox, Brave and Arc. A Safari version is on the way.';
      case 'firefox':
        return store
          ? 'Once it’s installed, pin it to the toolbar, then connect it with a token from below.'
          : 'The Firefox version isn’t in Firefox Add-ons yet. Testers get it from us directly for now.';
      default:
        return store
          ? 'For Chrome, Edge, Brave and Arc. Once it’s installed, pin it to the toolbar, click it, then Connect with Weavio.'
          : 'The extension isn’t in the Chrome Web Store yet. Testers get it from us directly for now.';
    }
  })();

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[11px] border border-border bg-surface px-[15px] py-[13px] shadow-[0_1px_2px_rgba(60,40,20,.05)]">
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[14px] font-semibold">Get the Weavio extension</p>
        <p className="m-0 mt-0.5 text-[12.5px] text-muted">{note}</p>
      </div>
      {store ? (
        <a
          href={store.url}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-[10px] bg-accent-dark px-4 py-2 text-[13.5px] font-bold text-accent-fg transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          {store.label}
        </a>
      ) : null}
    </div>
  );
}
