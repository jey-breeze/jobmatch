import type { ReactNode } from 'react';
import { NavBar } from '@/components/NavBar';
import { isCurrentUserAdmin } from '@/app/admin/guard';

export default async function FeedLayout({ children }: { children: ReactNode }) {
  const isAdmin = await isCurrentUserAdmin();
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <NavBar active="feed" isAdmin={isAdmin} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
