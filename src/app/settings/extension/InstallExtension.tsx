'use client';

import { useSyncExternalStore } from 'react';
import { installTarget, type InstallTarget } from '@/lib/ext/browser-label';

/**
 * Where to get the extension, for the browser this page is open in: an Add to
 * Chrome button for Chrome and the browsers that install from its store, or a
 * plain note for the ones it doesn't serve yet. The server can't know the
 * browser, so it renders the neutral state and the client fills it in.
 */

const noSubscription = () => () => {};
export function InstallExtension({ storeUrl }: { storeUrl: string | null }) {
  const target = useSyncExternalStore<InstallTarget | null>(
    noSubscription,
    () => installTarget(navigator.userAgent),
    () => null,
  );

  const note = (() => {
    if (!storeUrl) return 'The extension isn’t in the Chrome Web Store yet. Testers get it from us directly for now.';
    switch (target) {
      case 'firefox':
      case 'safari':
        return 'The extension works in Chrome, Edge, Brave and Arc. Firefox and Safari versions are on the way.';
      case 'mobile':
        return 'Browser extensions need a desktop browser. Open Weave on your computer in Chrome, Edge, Brave or Arc.';
      default:
        return 'For Chrome, Edge, Brave and Arc. Once it’s installed, pin it to the toolbar, then connect it below.';
    }
  })();
  const showButton = storeUrl !== null && (target === 'chrome-web-store' || target === 'unknown');

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[11px] border border-border bg-surface px-[15px] py-[13px] shadow-[0_1px_2px_rgba(60,40,20,.05)]">
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[14px] font-semibold">Get the Weave extension</p>
        <p className="m-0 mt-0.5 text-[12.5px] text-muted">{note}</p>
      </div>
      {showButton && storeUrl ? (
        <a
          href={storeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-[10px] bg-accent-dark px-4 py-2 text-[13.5px] font-bold text-accent-fg transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Add to Chrome
        </a>
      ) : null}
    </div>
  );
}
