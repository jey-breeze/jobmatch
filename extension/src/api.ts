import type { RawPage } from '../../src/lib/ext/page-job';
import type { ApiFailure, CaptureSaved, TrackChoice, TrackSaved } from '../../src/lib/ext/protocol';
import { isTokenShaped } from '../../src/lib/ext/token-shape';

/**
 * Calls to the Weave extension API. No `chrome.*` here, so it is unit-tested
 * with a fake fetch; the popup supplies the real one.
 *
 * Requests send the bearer token and deliberately omit cookies: the extension
 * authenticates only as the token's user, never as whoever is signed in to the
 * Weave site in this browser.
 */

export type MeResult =
  | { kind: 'ok'; email: string | null; name: string | null }
  /** The pasted text isn't shaped like a token — caught before any request. */
  | { kind: 'malformed' }
  /** 401: the token is unknown or was revoked. */
  | { kind: 'auth' }
  /** The request never got a response (offline, DNS, blocked). */
  | { kind: 'network' }
  /** Any other failure on Weave's side. */
  | { kind: 'server' };

export async function fetchMe(
  apiBase: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MeResult> {
  if (!isTokenShaped(token)) return { kind: 'malformed' };

  let res: Response;
  try {
    res = await fetchImpl(`${apiBase}/api/ext/me`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'omit',
    });
  } catch {
    return { kind: 'network' };
  }

  if (res.status === 401) return { kind: 'auth' };
  if (!res.ok) return { kind: 'server' };

  try {
    const body = (await res.json()) as { ok?: unknown; email?: unknown; name?: unknown };
    if (body.ok !== true) return { kind: 'server' };
    return {
      kind: 'ok',
      email: typeof body.email === 'string' ? body.email : null,
      name: typeof body.name === 'string' ? body.name : null,
    };
  } catch {
    return { kind: 'server' };
  }
}

// ---------------------------------------------------------------- save + track

/** Why a save or track failed, in terms the popup can act on. */
export type ApiError =
  /** 401: the token is unknown or was revoked. The popup disconnects. */
  | { kind: 'auth' }
  | { kind: 'network' }
  /** Weave refused the request and said why (e.g. no job title on the page). */
  | { kind: 'rejected'; message: string }
  | { kind: 'server'; message: string | null };

export type SaveResult = { kind: 'ok'; saved: CaptureSaved } | ApiError;
export type TrackResult = { kind: 'ok'; tracked: TrackSaved } | ApiError;

async function postJson(
  apiBase: string,
  path: string,
  token: string,
  body: unknown,
  fetchImpl: typeof fetch,
): Promise<{ status: number; json: unknown } | { kind: 'network' }> {
  let res: Response;
  try {
    res = await fetchImpl(`${apiBase}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify(body),
    });
  } catch {
    return { kind: 'network' };
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // A non-JSON body (a proxy error page) is handled as a server failure below.
  }
  return { status: res.status, json };
}

function failure(status: number, json: unknown): ApiError {
  if (status === 401) return { kind: 'auth' };
  const message =
    json && typeof json === 'object' && typeof (json as ApiFailure).message === 'string'
      ? (json as ApiFailure).message ?? null
      : null;
  // 4xx other than auth: Weave looked at the request and said no, with a reason.
  if (status >= 400 && status < 500 && message) return { kind: 'rejected', message };
  return { kind: 'server', message };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Send the page to Weave: it is read, saved (or found), and scored. */
export async function saveJob(
  apiBase: string,
  token: string,
  page: RawPage,
  fetchImpl: typeof fetch = fetch,
): Promise<SaveResult> {
  const res = await postJson(apiBase, '/api/ext/capture', token, { page }, fetchImpl);
  if ('kind' in res) return res;
  const { status, json } = res;
  if (status === 200 && isRecord(json) && json.ok === true && typeof json.jobId === 'string') {
    return { kind: 'ok', saved: json as unknown as CaptureSaved };
  }
  return failure(status, json);
}

/** Put a saved job on the tracker at Saved or Applied. */
export async function trackJob(
  apiBase: string,
  token: string,
  jobId: string,
  stage: TrackChoice,
  fetchImpl: typeof fetch = fetch,
): Promise<TrackResult> {
  const res = await postJson(apiBase, '/api/ext/track', token, { jobId, stage }, fetchImpl);
  if ('kind' in res) return res;
  const { status, json } = res;
  if (status === 200 && isRecord(json) && json.ok === true && typeof json.stage === 'string') {
    return { kind: 'ok', tracked: json as unknown as TrackSaved };
  }
  return failure(status, json);
}
