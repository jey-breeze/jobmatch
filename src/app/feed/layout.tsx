import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';

export default function FeedLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell active="feed" maxWidth="max-w-6xl">
      {children}
    </AppShell>
  );
}
