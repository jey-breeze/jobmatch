import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';

export default function InterviewCoachLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell active="interview-coach" maxWidth="max-w-3xl">
      {children}
    </AppShell>
  );
}
