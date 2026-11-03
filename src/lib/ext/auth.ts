import 'server-only';

import { NextResponse, type NextRequest } from 'next/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { hashToken, parseBearer } from './token';

/**
 * Authentication for the browser extension's API routes (`/api/ext/*`).
 *
 * Those requests carry a bearer token, not a session cookie, so the proxy
 * lets them through (`/api/ext` is a public prefix) and every route calls
 * `authenticateExt` first. The token is hashed and looked up with the
 * service-role client; an unknown or revoked token is a 401. Everything the
 * route does after that must be scoped to the returned `userId` — the service
 * client bypasses RLS, so that scoping is the whole of the authorization.
 */

/** Minimum gap between `last_used_at` writes, so every call isn't a write. */
const LAST_USED_WRITE_INTERVAL_MS = 5 * 60 * 1000;

export type ExtAuth =
  | { ok: true; userId: string; supabase: ReturnType<typeof createServiceClient> }
  | { ok: false; response: NextResponse };

function unauthorized(): ExtAuth {
  return {
    ok: false,
    response: NextResponse.json(
      { ok: false, error: 'auth', message: 'Reconnect the extension in Weavio → Settings → Extension.' },
      { status: 401 },
    ),
  };
}

function unavailable(): ExtAuth {
  return {
    ok: false,
    response: NextResponse.json(
      { ok: false, error: 'unavailable', message: 'Weavio is briefly unavailable. Try again in a minute.' },
      { status: 503 },
    ),
  };
}

/** `requestId` tags the log lines (see route.ts). */
export async function authenticateExt(request: NextRequest, requestId = '-'): Promise<ExtAuth> {
  const token = parseBearer(request.headers.get('authorization'));
  if (!token) return unauthorized();

  if (!hasServiceRole()) {
    console.error(`[ext-auth] ${requestId} SUPABASE_SERVICE_ROLE_KEY is not set`);
    return unavailable();
  }

  const supabase = createServiceClient();
  const { data: row, error } = await supabase
    .from('extension_tokens')
    .select('id, user_id, last_used_at')
    .eq('token_hash', hashToken(token))
    .is('revoked_at', null)
    .maybeSingle();

  if (error) {
    console.error(`[ext-auth] ${requestId} token lookup failed:`, error.message);
    return unavailable();
  }
  if (!row) return unauthorized();

  const lastUsed = row.last_used_at ? Date.parse(row.last_used_at) : 0;
  if (Date.now() - lastUsed > LAST_USED_WRITE_INTERVAL_MS) {
    const { error: touchError } = await supabase
      .from('extension_tokens')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', row.id);
    // A failed timestamp write must not fail the request; it is bookkeeping.
    if (touchError) console.error(`[ext-auth] ${requestId} last_used_at update failed:`, touchError.message);
  }

  return { ok: true, userId: row.user_id, supabase };
}
