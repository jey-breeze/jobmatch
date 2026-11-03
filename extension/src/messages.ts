import {
  MSG_CONNECT,
  MSG_PING,
  type ConnectResponse,
  type PingResponse,
} from '../../src/lib/ext/protocol';
import type { MeResult } from './api';

/**
 * Handles messages the Weavio site sends during one-click connect. No
 * `chrome.*` here — the background script supplies the real dependencies — so
 * the security checks are unit-tested.
 *
 * Checks, in order: the sender must be the Weavio origin this build talks to;
 * a connect must carry a token that actually works (verified against
 * /api/ext/me) before it is stored.
 */

export interface MessageDeps {
  /** The one Weavio origin this build trusts. */
  origin: string;
  version: string;
  verify: (token: string) => Promise<MeResult>;
  store: (token: string) => Promise<void>;
}

export async function handleExternalMessage(
  message: unknown,
  senderOrigin: string | undefined,
  deps: MessageDeps,
): Promise<PingResponse | ConnectResponse> {
  if (senderOrigin !== deps.origin) return { ok: false, error: 'origin' };

  const msg = (message ?? {}) as { type?: unknown; token?: unknown };

  if (msg.type === MSG_PING) return { ok: true, version: deps.version };

  if (msg.type === MSG_CONNECT) {
    if (typeof msg.token !== 'string') return { ok: false, error: 'malformed' };
    const result = await deps.verify(msg.token.trim());
    if (result.kind !== 'ok') return { ok: false, error: result.kind };
    await deps.store(msg.token.trim());
    return { ok: true, email: result.email };
  }

  return { ok: false, error: 'unknown' };
}
