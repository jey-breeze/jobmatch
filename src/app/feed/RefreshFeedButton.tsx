'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui';
import { refreshFeed } from './actions';

/**
 * On-demand scoring trigger. Ingestion runs on the worker (GitHub Actions);
 * this scores any jobs the user hasn't been shown yet into their feed without
 * waiting for the daily cron.
 */
export function RefreshFeedButton() {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  function onClick() {
    setNotice(null);
    setError(null);
    startTransition(async () => {
      const result = await refreshFeed();
      if (result.error) {
        setError(result.error);
        return;
      }
      const n = result.scored ?? 0;
      setNotice(n === 0 ? 'Feed is up to date.' : `Scored ${n} new job${n === 1 ? '' : 's'}.`);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="secondary" size="sm" onClick={onClick} disabled={pending}>
        {pending ? 'Refreshing…' : 'Refresh feed'}
      </Button>
      {notice ? <span className="text-xs text-muted">{notice}</span> : null}
      {error ? <span className="text-xs text-red-600 dark:text-red-400">{error}</span> : null}
    </div>
  );
}
