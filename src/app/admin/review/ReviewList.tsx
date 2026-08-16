'use client';

import { useState, useTransition } from 'react';
import { Alert, Button, Card } from '@/components/ui';
import { allowCompany, blockCompany } from './actions';

export interface PendingCompany {
  id: string;
  name: string;
  domain: string | null;
  ats_platform: string | null;
  ats_slug: string | null;
  priority: number;
  created_at: string;
}

export function ReviewList({ companies }: { companies: PendingCompany[] }) {
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function act(id: string, fn: (id: string) => Promise<{ error: string | null }>) {
    setError(null);
    setPendingId(id);
    startTransition(async () => {
      const result = await fn(id);
      if (result.error) setError(result.error);
      setPendingId(null);
    });
  }

  if (companies.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-8 text-center">
        <p className="text-sm text-muted">
          No companies awaiting review. Suspicious companies surfaced by discovery show up here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {companies.map((c) => {
        const busy = isPending && pendingId === c.id;
        return (
          <Card key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-medium">{c.name}</span>
                {c.ats_platform ? (
                  <span className="rounded-full bg-border/60 px-2 py-0.5 text-xs text-muted">
                    {c.ats_platform}
                    {c.ats_slug ? `: ${c.ats_slug}` : ''}
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted">
                {c.domain ?? 'no domain'} · priority {c.priority} · added{' '}
                {new Date(c.created_at).toLocaleDateString()}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => act(c.id, allowCompany)}>
                Allow
              </Button>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => act(c.id, blockCompany)}>
                Block
              </Button>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
