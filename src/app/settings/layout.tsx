import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import { SettingsNav } from './SettingsNav';

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell active="settings" maxWidth="max-w-3xl">
      <h1 className="mb-4 text-xl font-semibold">Settings</h1>
      <SettingsNav />
      <div className="mt-6">{children}</div>
    </AppShell>
  );
}
