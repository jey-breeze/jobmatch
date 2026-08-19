import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';

export default function FeedLayout({ children }: { children: ReactNode }) {
  return <AppShell active="feed">{children}</AppShell>;
}
