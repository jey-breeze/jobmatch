import type { ReactNode } from 'react';
import { NavBar } from '@/components/NavBar';
import { SettingsNav } from './SettingsNav';

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <NavBar active="settings" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6">
        <h1 className="mb-4 text-xl font-semibold">Settings</h1>
        <SettingsNav />
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}
