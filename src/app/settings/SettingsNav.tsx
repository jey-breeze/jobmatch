'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cx } from '@/components/ui';

const TABS = [
  { href: '/settings/profile', label: 'Profile' },
  { href: '/settings/resume', label: 'Resume' },
  { href: '/settings/applications', label: 'Applications' },
  { href: '/settings/extension', label: 'Extension' },
  { href: '/settings/account', label: 'Account' },
];

export function SettingsNav() {
  const pathname = usePathname();

  return (
    <nav className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-background p-1">
      {TABS.map((tab) => {
        const active = pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={cx(
              'rounded-lg px-3.5 py-1.5 text-sm font-semibold transition',
              active
                ? 'bg-surface text-foreground shadow-[0_1px_2px_rgba(42,35,32,0.12)]'
                : 'text-muted hover:text-foreground',
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
