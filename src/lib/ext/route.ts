import 'server-only';

import { NextResponse, type NextRequest } from 'next/server';
import { authenticateExt } from './auth';
import { REQUEST_ID_HEADER } from './protocol';

/**
 * The wrapper every `/api/ext/*` route runs in (extension build plan, Step
 * 4.1): a request id, token auth, the per-account rate limit, and a last-resort
 * 500. The handler gets the authenticated user and a logger that tags each
 * line with the route and request id.
 *
 * Every response carries the request id in `X-Weave-Request-Id`, including a
 * 401 or a 429, and the popup shows it on server errors as a reference, so a
 * report from a user finds its log line.
 */

export type RateBucket = 'capture' | 'tailor' | 'track' | 'read';

/**
 * Requests per account per window. Set well above anyone's real use, so only
 * a runaway script or a leaked token meets them: saving a job a minute for an
 * hour, a tailor every five minutes. Spend is capped separately
 * (claim_llm_calls per day, claim_entitlement per month).
 */
export const RATE_LIMITS: Record<RateBucket, { limit: number; windowSeconds: number }> = {
  // Reads the page, may call an ATS API and the LLM, scores the job.
  capture: { limit: 60, windowSeconds: 3600 },
  // A minute of Sonnet per call; the monthly entitlement is the real bound.
  tailor: { limit: 12, windowSeconds: 3600 },
  // Cheap to record, but each one rescores the user's feed afterwards.
  track: { limit: 120, windowSeconds: 3600 },
  // Who am I, and the application profile: one each per popup open or fill.
  read: { limit: 600, windowSeconds: 3600 },
};

export interface ExtContext {
  userId: string;
  supabase: Extract<Awaited<ReturnType<typeof authenticateExt>>, { ok: true }>['supabase'];
  requestId: string;
  /** console.error tagged with the route, the request id and the user. */
  log: (message: string, error?: unknown) => void;
}

type Handler = (request: NextRequest, ctx: ExtContext) => Promise<NextResponse>;

/** Short enough to read out, unique enough alongside a timestamp. */
export function newRequestId(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
}

export function extError(status: number, error: string, message: string, headers?: Record<string, string>): NextResponse {
  return NextResponse.json({ ok: false, error, message }, { status, headers });
}

function minutes(seconds: number): string {
  const m = Math.ceil(seconds / 60);
  return m <= 1 ? 'a minute' : `${m} minutes`;
}

export function extRoute(name: string, bucket: RateBucket, handler: Handler) {
  return async (request: NextRequest): Promise<NextResponse> => {
    const requestId = newRequestId();
    const tagged = (response: NextResponse) => {
      response.headers.set(REQUEST_ID_HEADER, requestId);
      return response;
    };

    const auth = await authenticateExt(request, requestId);
    if (!auth.ok) return tagged(auth.response);

    const { userId, supabase } = auth;
    const log = (message: string, error?: unknown) =>
      error === undefined
        ? console.error(`[ext-${name}] ${requestId} user=${userId} ${message}`)
        : console.error(`[ext-${name}] ${requestId} user=${userId} ${message}`, error);

    const { limit, windowSeconds } = RATE_LIMITS[bucket];
    const { data, error } = await supabase.rpc('hit_extension_rate_limit', {
      p_user_id: userId,
      p_bucket: bucket,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    const verdict = data?.[0];
    if (error || !verdict) {
      // Fail open: the counter is a guard against runaways, and spend has its
      // own caps. Refusing every request because a counter write failed would
      // turn a small outage into a total one.
      log(`rate limit check failed, allowing: ${error?.message ?? 'no row returned'}`);
    } else if (!verdict.allowed) {
      console.warn(`[ext-${name}] ${requestId} user=${userId} rate limited (${bucket}, ${limit}/${windowSeconds}s)`);
      return tagged(
        extError(
          429,
          'rate_limited',
          `That's more requests than Weavio allows in an hour. Try again in ${minutes(verdict.retry_after)}.`,
          { 'Retry-After': String(verdict.retry_after) },
        ),
      );
    }

    try {
      return tagged(await handler(request, { userId, supabase, requestId, log }));
    } catch (thrown) {
      log('unhandled error', thrown);
      return tagged(extError(500, 'server', "Something went wrong on Weavio's side. Try again in a moment."));
    }
  };
}
