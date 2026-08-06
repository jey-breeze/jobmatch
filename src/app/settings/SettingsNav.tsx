'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cx } from '@/components/ui';

const TABS = [
  { href: '/settings/profile', label: 'Profile' },
  { href: '/settings/resume', label: 'Resume' },
  { href: '/settings/sources', label: 'Sources' },
  { href: '/settings/learning', label: 'Learning' },
];

export function SettingsNav() {
  const pathname = usePathname();

  return (
    <nav className="flex flex-wrap gap-1 border-b border-border">
      {TABS.map((tab) => {
        const active = pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cx(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition',
              active
                ? 'border-accent text-foreground'
                : 'border-transparent text-muted hover:text-foreground',
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
