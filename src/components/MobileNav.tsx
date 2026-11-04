'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { WeaveMark } from '@/components/WeaveMark';
import { Wordmark } from '@/components/Wordmark';

/**
 * Mobile-only top bar + slide-out drawer. Shown below md; the desktop column
 * (in Sidebar) takes over at md+. The drawer renders the same SidebarInner
 * content passed as children; tapping a link or the backdrop closes it.
 */
export function MobileNav({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="md:hidden">
      <div className="flex items-center justify-between border-b border-border bg-surface px-4 py-3">
        <Link href="/feed" className="flex items-center gap-2">
          <WeaveMark size={22} />
          <Wordmark className="text-[23px]" />
        </Link>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-border/50 hover:text-foreground"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {open ? (
        <div className="fixed inset-0 z-40">
          <div
            className="absolute inset-0 bg-foreground/30"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          {/* Closing on any click inside lets a tapped nav link navigate and dismiss the drawer together. */}
          <div
            className="absolute left-0 top-0 h-full w-64 overflow-y-auto border-r border-border bg-surface shadow-xl"
            onClick={() => setOpen(false)}
          >
            {children}
          </div>
        </div>
      ) : null}
    </div>
  );
}
