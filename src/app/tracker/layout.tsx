import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';

export default function TrackerLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell active="tracker" maxWidth="max-w-6xl">
      {children}
    </AppShell>
  );
}
