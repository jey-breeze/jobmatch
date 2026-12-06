'use client';

import { useState } from 'react';
import { cx } from '@/components/ui';

type Theme = 'light' | 'dark';

/**
 * Flips the app between the Loom light and dark themes. Writes the choice to a
 * cookie (so the server sets data-theme before paint, no flash) and updates the
 * <html> attribute immediately for an instant switch — no reload. The initial
 * theme is passed from the server (the same cookie the layout reads), so there's
 * no mount-time DOM read.
 */
export function ThemeToggle({
  initialTheme,
  className,
}: {
  initialTheme: Theme;
  className?: string;
}) {
  const [theme, setTheme] = useState<Theme>(initialTheme);

  function toggle() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    document.documentElement.removeAttribute('data-theme-default');
    document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`;
  }

  const dark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${dark ? 'light' : 'dark'} mode`}
      title={`Switch to ${dark ? 'light' : 'dark'} mode`}
      className={cx(
        'inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-border/50 hover:text-foreground',
        className,
      )}
    >
      {dark ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="4.5" stroke="currentColor" strokeWidth="2" />
          <path
            d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M20 14.5A8 8 0 0 1 9.5 4a7 7 0 1 0 10.5 10.5Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </button>
  );
}
