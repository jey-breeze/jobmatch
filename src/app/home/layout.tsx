import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';

export default function HomeLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell active="home" maxWidth="max-w-4xl">
      {children}
    </AppShell>
  );
}
