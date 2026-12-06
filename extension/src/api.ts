import type { RawPage } from '../../src/lib/ext/page-job';
import {
  REQUEST_ID_HEADER,
  TAILOR_HEADERS,
  type ApiFailure,
  type ApplicationProfileData,
  type CaptureEdits,
  type CaptureSaved,
  type ResumeFormat,
  type TailorModeChoice,
  type TrackChoice,
  type TrackSaved,
} from '../../src/lib/ext/protocol';
import { isTokenShaped } from '../../src/lib/ext/token-shape';

/**
 * Calls to the Weavio extension API. No `chrome.*` here, so it is unit-tested
 * with a fake fetch; the popup supplies the real one.
 *
 * Requests send the bearer token and deliberately omit cookies: the extension
 * authenticates only as the token's user, never as whoever is signed in to the
 * Weavio site in this browser.
 */

export type MeResult =
  | { kind: 'ok'; email: string | null; name: string | null }
  /** The pasted text isn't shaped like a token — caught before any request. */
  | { kind: 'malformed' }
  /** 401: the token is unknown or was revoked. */
  | { kind: 'auth' }
  /** The request never got a response (offline, DNS, blocked). */
  | { kind: 'network' }
  /** Any other failure on Weavio's side: its message, if any, and the request id. */
  | { kind: 'server'; message: string | null; ref: string | null };

/** The request id Weavio tagged a response with, for the user to quote. */
const refOf = (res: Response): string | null => res.headers.get(REQUEST_ID_HEADER);

/** A failure message with the request id appended, so a report finds the log line. */
export function withReference(text: string, ref: string | null): string {
  return ref ? `${text} (Reference ${ref})` : text;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

const messageOf = (json: unknown): string | null =>
  json && typeof json === 'object' && typeof (json as ApiFailure).message === 'string' ? (json as ApiFailure).message ?? null : null;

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

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Not JSON (a gateway error page): a server failure, below.
  }
  if (!res.ok || !isRecord(body) || body.ok !== true) return { kind: 'server', message: messageOf(body), ref: refOf(res) };
  return {
    kind: 'ok',
    email: typeof body.email === 'string' ? body.email : null,
    name: typeof body.name === 'string' ? body.name : null,
  };
}

// ---------------------------------------------------------------- save + track

/** Why a save or track failed, in terms the popup can act on. */
export type ApiError =
  /** 401: the token is unknown or was revoked. The popup disconnects. */
  | { kind: 'auth' }
  | { kind: 'network' }
  /** Weavio refused the request and said why (e.g. no job title on the page). */
  | { kind: 'rejected'; message: string; code: string | null }
  | { kind: 'server'; message: string | null; ref: string | null };

export type SaveResult = { kind: 'ok'; saved: CaptureSaved } | ApiError;
export type TrackResult = { kind: 'ok'; tracked: TrackSaved } | ApiError;

async function postJson(
  apiBase: string,
  path: string,
  token: string,
  body: unknown,
  fetchImpl: typeof fetch,
): Promise<{ status: number; json: unknown; ref: string | null } | { kind: 'network' }> {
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
  return { status: res.status, json, ref: refOf(res) };
}

function failure(status: number, json: unknown, ref: string | null): ApiError {
  if (status === 401) return { kind: 'auth' };
  const message = messageOf(json);
  const code =
    json && typeof json === 'object' && typeof (json as ApiFailure).error === 'string' ? (json as ApiFailure).error : null;
  // 4xx other than auth: Weavio looked at the request and said no, with a reason.
  if (status >= 400 && status < 500 && message) return { kind: 'rejected', message, code };
  return { kind: 'server', message, ref };
}


/**
 * Send the page to Weavio: it is read, saved (or found), and scored. `edits`
 * are the person's own title, employer and location, which win over Weavio's
 * reading; only the fields they gave are sent.
 */
export async function saveJob(
  apiBase: string,
  token: string,
  page: RawPage,
  fetchImpl: typeof fetch = fetch,
  edits: CaptureEdits | null = null,
): Promise<SaveResult> {
  const res = await postJson(apiBase, '/api/ext/capture', token, edits ? { page, edits } : { page }, fetchImpl);
  if ('kind' in res) return res;
  const { status, json, ref } = res;
  if (status === 200 && isRecord(json) && json.ok === true && typeof json.jobId === 'string') {
    return { kind: 'ok', saved: json as unknown as CaptureSaved };
  }
  return failure(status, json, ref);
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
  const { status, json, ref } = res;
  if (status === 200 && isRecord(json) && json.ok === true && typeof json.stage === 'string') {
    return { kind: 'ok', tracked: json as unknown as TrackSaved };
  }
  return failure(status, json, ref);
}

// ---------------------------------------------------------------- tailor

export interface TailoredFile {
  bytes: Uint8Array;
  filename: string;
  mime: string;
  atsScore: number | null;
}

export type TailorResult = { kind: 'ok'; file: TailoredFile } | ApiError;

/**
 * Ask Weavio for a resume tailored to a saved job. Takes about a minute; the
 * background worker makes this call so closing the popup doesn't cancel it.
 */
export async function tailorResume(
  apiBase: string,
  token: string,
  request: { jobId: string; mode: TailorModeChoice; format: ResumeFormat },
  fetchImpl: typeof fetch = fetch,
): Promise<TailorResult> {
  let res: Response;
  try {
    res = await fetchImpl(`${apiBase}/api/ext/tailor`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      credentials: 'omit',
      // The time zone names the file's month in the user's own calendar.
      body: JSON.stringify({ ...request, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
  } catch {
    return { kind: 'network' };
  }

  if (res.status === 200) {
    const bytes = new Uint8Array(await res.arrayBuffer());
    const ats = Number(res.headers.get(TAILOR_HEADERS.atsScore));
    return {
      kind: 'ok',
      file: {
        bytes,
        filename: res.headers.get(TAILOR_HEADERS.filename) || `Resume.${request.format}`,
        mime: res.headers.get('Content-Type') ?? 'application/octet-stream',
        atsScore: Number.isFinite(ats) ? ats : null,
      },
    };
  }

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // Not JSON (a gateway timeout page): reported as a server failure.
  }
  return failure(res.status, json, refOf(res));
}

// ---------------------------------------------------------------- autofill

/** `profile` is null until the user saves one in Settings, Applications. */
export type ProfileResult = { kind: 'ok'; profile: ApplicationProfileData | null } | ApiError;

/** The user's application profile, which autofill fills forms from. */
export async function fetchProfile(apiBase: string, token: string, fetchImpl: typeof fetch = fetch): Promise<ProfileResult> {
  let res: Response;
  try {
    res = await fetchImpl(`${apiBase}/api/ext/profile`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'omit',
    });
  } catch {
    return { kind: 'network' };
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // Not JSON: reported as a server failure below.
  }
  if (res.status === 200 && isRecord(json) && json.ok === true && (json.profile === null || isRecord(json.profile))) {
    return { kind: 'ok', profile: json.profile as ApplicationProfileData | null };
  }
  return failure(res.status, json, refOf(res));
}
