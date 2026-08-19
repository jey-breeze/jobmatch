import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';

export default function NetworkLayout({ children }: { children: ReactNode }) {
  return <AppShell active="network">{children}</AppShell>;
}
