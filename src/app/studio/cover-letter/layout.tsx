import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';

export default function CoverLetterBuilderLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell active="cover-letter-builder" maxWidth="max-w-3xl">
      {children}
    </AppShell>
  );
}
