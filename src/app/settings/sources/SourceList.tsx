'use client';

import { useState, useTransition } from 'react';
import { Alert, Button, Card, cx } from '@/components/ui';
import type { JobSource } from '@/lib/types';
import { deleteSource, runIngestionNow, setSourceActive, type IngestSourceResultLike } from './actions';
import type { AdapterMeta } from './AddSourceForm';

const STATUS_TONE: Record<string, string> = {
  ok: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  error: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
};

function timeAgo(iso: string | null): string {
  if (!iso) return 'Never run';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Never run';
  const mins = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function SourceList({ sources, adapters }: { sources: JobSource[]; adapters: AdapterMeta[] }) {
  const labelFor = (type: string) => adapters.find((a) => a.type === type)?.label ?? type;

  const [pendingId, setPendingId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [ingesting, startIngest] = useTransition();
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [setupHint, setSetupHint] = useState<string | null>(null);
  const [results, setResults] = useState<IngestSourceResultLike[] | null>(null);
  const [scored, setScored] = useState<number | null>(null);

  function toggleActive(source: JobSource) {
    setRowError(null);
    setPendingId(source.id);
    startTransition(async () => {
      const result = await setSourceActive(source.id, !source.active);
      if (result.error) setRowError(result.error);
      setPendingId(null);
    });
  }

  function onDelete(source: JobSource) {
    if (!confirm(`Remove "${source.name}"? This cannot be undone.`)) return;
    setRowError(null);
    setPendingId(source.id);
    startTransition(async () => {
      const result = await deleteSource(source.id);
      if (result.error) setRowError(result.error);
      setPendingId(null);
    });
  }

  function onRunIngestion() {
    setIngestError(null);
    setSetupHint(null);
    setResults(null);
    setScored(null);
    startIngest(async () => {
      const result = await runIngestionNow();
      if (result.error) setIngestError(result.error);
      setSetupHint(result.setupHint);
      setResults(result.results);
      setScored(result.scored);
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Your sources</h2>
        <Button size="sm" variant="secondary" onClick={onRunIngestion} disabled={ingesting}>
          {ingesting ? 'Running…' : 'Run ingestion now'}
        </Button>
      </div>

      {ingestError ? (
        <Alert tone="error">
          {ingestError}
          {setupHint ? <span className="mt-1 block text-xs">{setupHint}</span> : null}
        </Alert>
      ) : null}

      {results && !ingestError ? (
        <Alert tone="success">
          Ingested from {results.length} source{results.length === 1 ? '' : 's'}
          {typeof scored === 'number' ? ` · scored ${scored} new job${scored === 1 ? '' : 's'}` : ''}.
        </Alert>
      ) : null}

      {results ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Source</th>
                <th className="px-3 py-2 font-medium">Fetched</th>
                <th className="px-3 py-2 font-medium">Inserted</th>
                <th className="px-3 py-2 font-medium">Error</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r, i) => (
                <tr key={r.sourceId ?? i} className="border-b border-border last:border-0">
                  <td className="px-3 py-2">{r.name ?? r.sourceId ?? '—'}</td>
                  <td className="px-3 py-2 tabular-nums">{r.fetched ?? '—'}</td>
                  <td className="px-3 py-2 tabular-nums">{r.inserted ?? '—'}</td>
                  <td className="px-3 py-2 text-red-700 dark:text-red-400">{r.error ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {rowError ? <Alert tone="error">{rowError}</Alert> : null}

      {sources.length === 0 ? (
        <p className="text-sm text-muted">No sources configured yet.</p>
      ) : (
        <div className="grid gap-2">
          {sources.map((source) => (
            <Card key={source.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{source.name}</span>
                  <span className="rounded-full bg-border/60 px-2 py-0.5 text-xs text-muted">
                    {labelFor(source.type)}
                  </span>
                  {source.last_run_status ? (
                    <span
                      className={cx(
                        'rounded-full px-2 py-0.5 text-xs font-medium',
                        STATUS_TONE[source.last_run_status] ?? 'bg-border/60 text-muted',
                      )}
                    >
                      {source.last_run_status}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-muted">
                  {timeAgo(source.last_run_at)}
                  {source.last_run_job_count != null ? ` · ${source.last_run_job_count} jobs` : ''}
                  {source.last_run_message ? ` · ${source.last_run_message}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <label className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={source.active}
                    disabled={isPending && pendingId === source.id}
                    onChange={() => toggleActive(source)}
                    className="accent-accent"
                  />
                  Active
                </label>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={isPending && pendingId === source.id}
                  onClick={() => onDelete(source)}
                >
                  Delete
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
