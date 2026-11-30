'use client';

import { useState, useSyncExternalStore, useTransition } from 'react';
import { Alert, Button, Card, Field, Input, cx } from '@/components/ui';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { installTarget } from '@/lib/ext/browser-label';
import { createExtensionToken, revokeExtensionToken } from './actions';

export interface TokenRow {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(d);
}

const noSubscription = () => () => {};

/**
 * The browsers connected to this account, each with Disconnect.
 *
 * Creating a token by hand is offered only in Firefox. Chrome and Edge connect
 * in one click from the extension, and "token" means nothing to someone who
 * just wants to save jobs. Firefox doesn't let a web page message an
 * extension, so it still needs the copy-and-paste route. The server can't see
 * the browser, so the form appears once the page knows it's Firefox.
 *
 * A freshly minted token is held only in this component's state: it is never
 * re-fetched and disappears on reload, which is the point. The server keeps
 * just its hash.
 */
export function ExtensionTokens({ tokens }: { tokens: TokenRow[] }) {
  const firefox = useSyncExternalStore(
    noSubscription,
    () => installTarget(navigator.userAgent) === 'firefox',
    () => false,
  );
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [creating, startCreate] = useTransition();
  const [revoking, startRevoke] = useTransition();

  const active = tokens.filter((t) => !t.revokedAt);
  const revoked = tokens.filter((t) => t.revokedAt);
  const confirming = tokens.find((t) => t.id === confirmId) ?? null;

  function create() {
    setError(null);
    setCopied(false);
    startCreate(async () => {
      const res = await createExtensionToken(label);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setFresh(res.token);
      setLabel('');
    });
  }

  async function copy() {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh);
      setCopied(true);
    } catch {
      setError('Couldn’t copy it automatically. Select the token and copy it by hand.');
    }
  }

  function revoke() {
    if (!confirmId) return;
    const id = confirmId;
    startRevoke(async () => {
      const res = await revokeExtensionToken(id);
      setConfirmId(null);
      if (!res.ok) setError(res.error);
    });
  }

  return (
    <div className="space-y-3.5">
      {fresh ? (
        <Card className="border-accent/40">
          <p className="m-0 text-sm font-semibold">Your new token</p>
          <p className="mb-3 mt-1 text-xs text-muted">
            Copy it now and paste it into the Weavio extension. For your security it’s shown only
            once. If you lose it, create another.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 select-all break-all rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs">
              {fresh}
            </code>
            <Button size="sm" onClick={copy}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setFresh(null)}>
              Done
            </Button>
          </div>
        </Card>
      ) : null}

      {error ? <Alert tone="error">{error}</Alert> : null}

      {firefox ? (
        <Card>
          <p className="m-0 text-sm font-semibold">Connect Firefox</p>
          <p className="mb-3 mt-1 text-xs text-muted">
            Firefox can’t connect in one click. Create a token here, then paste it into the Weavio
            extension.
          </p>
          <Field label="Name this browser" help="So you can tell your browsers apart, e.g. “Firefox on my laptop”.">
            <Input
              value={label}
              maxLength={60}
              placeholder="Firefox on my laptop"
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>
          <Button onClick={create} disabled={creating}>
            {creating ? 'Creating…' : 'Create token'}
          </Button>
        </Card>
      ) : null}

      <Card>
        <p className="m-0 mb-2 text-sm font-semibold">Connected browsers</p>
        {active.length === 0 ? (
          <p className="m-0 text-sm text-muted">
            No browsers connected yet. Click the Weavio icon in your toolbar, then Connect with Weavio.
          </p>
        ) : (
          <ul className="m-0 list-none divide-y divide-border p-0">
            {active.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="m-0 truncate text-sm font-medium">{t.label}</p>
                  <p className="m-0 text-xs text-muted">
                    Created {formatDate(t.createdAt)} ·{' '}
                    {t.lastUsedAt ? `last used ${formatDate(t.lastUsedAt)}` : 'never used'}
                  </p>
                </div>
                <Button size="sm" variant="danger" onClick={() => setConfirmId(t.id)}>
                  Disconnect
                </Button>
              </li>
            ))}
          </ul>
        )}

        {revoked.length > 0 ? (
          <details className="mt-3">
            <summary className="cursor-pointer text-xs text-muted">
              {revoked.length} disconnected {revoked.length === 1 ? 'browser' : 'browsers'}
            </summary>
            <ul className="m-0 mt-2 list-none p-0">
              {revoked.map((t) => (
                <li key={t.id} className={cx('py-1 text-xs text-muted')}>
                  {t.label}, disconnected {t.revokedAt ? formatDate(t.revokedAt) : ''}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </Card>

      <ConfirmDialog
        open={confirming !== null}
        title="Disconnect this browser?"
        body={
          <>
            <b>{confirming?.label}</b> will stop saving jobs to Weavio right away. You can connect it
            again from the extension.
          </>
        }
        confirmLabel="Disconnect"
        pending={revoking}
        onConfirm={revoke}
        onCancel={() => setConfirmId(null)}
      />
    </div>
  );
}
