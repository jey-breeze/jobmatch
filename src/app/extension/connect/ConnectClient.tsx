'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { browserLabel } from '@/lib/ext/browser-label';
import { MSG_CONNECT, MSG_PING, type ConnectResponse, type PingResponse } from '@/lib/ext/protocol';
import { createExtensionToken, revokeExtensionToken } from '../../settings/extension/actions';

/**
 * The confirm-and-hand-off half of one-click connect.
 *
 * 1. Find which allowlisted extension is installed (ping each, preferred first).
 * 2. On the user's click, create a token and send it to that extension.
 * 3. The extension verifies it and stores it; if the hand-off fails, the token
 *    is revoked here so no unused token is left active.
 *
 * `chrome.runtime.sendMessage` only exists on this page when an installed
 * extension lists this site in its `externally_connectable` — so in Firefox,
 * Safari, or a Chrome without the extension, the page offers the paste path.
 */

type Runtime = {
  sendMessage: (id: string, message: unknown, callback: (response: unknown) => void) => void;
  lastError?: { message?: string };
};

type View =
  | { kind: 'probing' }
  | { kind: 'missing' }
  | { kind: 'ready'; id: string; label: string; error?: string }
  | { kind: 'connecting'; id: string; label: string }
  | { kind: 'connected'; email: string | null };

const PING_TIMEOUT_MS = 1500;
/** The extension verifies the token against the API before replying. */
const CONNECT_TIMEOUT_MS = 12000;

function runtime(): Runtime | null {
  const chromeGlobal = (window as unknown as { chrome?: { runtime?: Partial<Runtime> } }).chrome;
  const rt = chromeGlobal?.runtime;
  return rt && typeof rt.sendMessage === 'function' ? (rt as Runtime) : null;
}

/** Send one message to an extension; null on no reply, error, or timeout. */
function send<T>(id: string, message: unknown, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const rt = runtime();
    if (!rt) {
      resolve(null);
      return;
    }
    let settled = false;
    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      rt.sendMessage(id, message, (response) => {
        // Reading lastError marks it handled (e.g. "Could not establish connection").
        finish(rt.lastError ? null : ((response ?? null) as T | null));
      });
    } catch {
      finish(null);
    }
  });
}

async function findExtension(ids: string[], preferred: string | null): Promise<string | null> {
  const order = preferred ? [preferred, ...ids.filter((id) => id !== preferred)] : ids;
  for (const id of order) {
    const reply = await send<PingResponse>(id, { type: MSG_PING }, PING_TIMEOUT_MS);
    if (reply?.ok) return id;
  }
  return null;
}

function thisBrowser(): string {
  const brave = Boolean((navigator as Navigator & { brave?: unknown }).brave);
  return browserLabel(navigator.userAgent, brave);
}

export function ConnectClient({
  extensionIds,
  preferredId,
  email,
}: {
  extensionIds: string[];
  preferredId: string | null;
  email: string | null;
}) {
  const [view, setView] = useState<View>({ kind: 'probing' });

  async function probe() {
    const id = await findExtension(extensionIds, preferredId);
    setView(id ? { kind: 'ready', id, label: thisBrowser() } : { kind: 'missing' });
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const id = await findExtension(extensionIds, preferredId);
      if (cancelled) return;
      setView(id ? { kind: 'ready', id, label: thisBrowser() } : { kind: 'missing' });
    })();
    return () => {
      cancelled = true;
    };
  }, [extensionIds, preferredId]);

  async function connect(id: string, label: string) {
    setView({ kind: 'connecting', id, label });

    const created = await createExtensionToken(label);
    if (!created.ok) {
      setView({ kind: 'ready', id, label, error: created.error });
      return;
    }

    const reply = await send<ConnectResponse>(id, { type: MSG_CONNECT, token: created.token }, CONNECT_TIMEOUT_MS);
    if (reply?.ok) {
      setView({ kind: 'connected', email: reply.email ?? email });
      return;
    }

    // The extension never got a working token; don't leave one active.
    await revokeExtensionToken(created.id);
    setView({
      kind: 'ready',
      id,
      label,
      error: 'The extension couldn’t finish connecting. Try again, or paste a token from Settings → Extension.',
    });
  }

  switch (view.kind) {
    case 'probing':
      return (
        <div className="space-y-2">
          <h1 className="text-lg font-semibold">Connect the Weavio extension</h1>
          <p className="text-sm text-muted">Looking for the extension in this browser…</p>
        </div>
      );

    case 'missing':
      return (
        <div className="space-y-3">
          <h1 className="text-lg font-semibold">Extension not found</h1>
          <p className="text-sm text-muted">
            We couldn’t find the Weavio extension in this browser. Make sure it’s installed and
            turned on, then try again. One-click connect works in Chrome, Edge, and Brave; in
            Firefox, paste a token instead.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void probe()}>Try again</Button>
            <Link href="/settings/extension" className="text-sm font-semibold text-accent-dark hover:underline">
              Paste a token instead
            </Link>
          </div>
        </div>
      );

    case 'ready':
    case 'connecting': {
      const busy = view.kind === 'connecting';
      return (
        <div className="space-y-3">
          <h1 className="text-lg font-semibold">Connect this browser to Weavio?</h1>
          <p className="text-sm text-muted">
            {email ? (
              <>
                You’re signed in as <b className="text-foreground">{email}</b>.{' '}
              </>
            ) : null}
            The extension will be able to save jobs to your account. You can disconnect it any time
            in Settings.
          </p>
          <p className="text-xs text-muted">
            It will appear in Settings as <b className="text-foreground">{view.label}</b>.
          </p>
          {view.kind === 'ready' && view.error ? <Alert tone="error">{view.error}</Alert> : null}
          <Button onClick={() => void connect(view.id, view.label)} disabled={busy} className="w-full">
            {busy ? 'Connecting…' : 'Connect this browser'}
          </Button>
        </div>
      );
    }

    case 'connected':
      return (
        <div className="space-y-3">
          <h1 className="text-lg font-semibold">You’re connected</h1>
          <p className="text-sm text-muted">
            This browser can now save jobs to Weavio
            {view.email ? (
              <>
                {' '}
                as <b className="text-foreground">{view.email}</b>
              </>
            ) : null}
            . You can close this tab.
          </p>
          <Link href="/home" className="text-sm font-semibold text-accent-dark hover:underline">
            Go to Weavio
          </Link>
        </div>
      );
  }
}
