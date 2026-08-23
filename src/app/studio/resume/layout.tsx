import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';

export default function ResumeBuilderLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell active="resume-builder" maxWidth="max-w-3xl">
      {children}
    </AppShell>
  );
}
