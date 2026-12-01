import { tokenFromRedirect, type ConnectResponse } from '../../src/lib/ext/protocol';
import type { MeResult } from './api';

/**
 * Firefox's one-click connect (protocol.ts, "Firefox connect"). The background
 * script runs it, since Firefox closes the popup as soon as the sign-in window
 * opens. No `browser.*` here: the caller passes the real calls in, so the
 * steps are unit-tested.
 *
 * 1. Open the connect page in the sign-in window, with this add-on's redirect
 *    address. Weavio only accepts Weavio's own.
 * 2. The window ends on that address with the token in the fragment.
 * 3. Verify the token against the API before keeping it, as a pasted or
 *    Chrome-delivered token is.
 */
export interface ConnectWindowDeps {
  /** The connect page for this add-on's redirect address. */
  connectUrl: string;
  /** `identity.launchWebAuthFlow`; rejects when the window is closed or fails. */
  launch: (url: string) => Promise<string | undefined>;
  verify: (token: string) => Promise<MeResult>;
  store: (token: string) => Promise<void>;
}

export async function connectInWindow(deps: ConnectWindowDeps): Promise<ConnectResponse> {
  let ended: string | undefined;
  try {
    ended = await deps.launch(deps.connectUrl);
  } catch {
    // Closed by the user, or Firefox couldn't open it: nothing was connected.
    return { ok: false, error: 'unknown' };
  }
  const token = tokenFromRedirect(ended);
  if (!token) return { ok: false, error: 'malformed' };
  const result = await deps.verify(token);
  if (result.kind !== 'ok') return { ok: false, error: result.kind };
  await deps.store(token);
  return { ok: true, email: result.email };
}
