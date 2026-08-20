// Build-time guard: importing this from a Client Component is a hard error
// rather than a silent no-op. Next never inlines non-NEXT_PUBLIC_ env vars into
// the client bundle, so the key itself cannot leak — but this makes the mistake
// fail loudly at build instead of shipping a client that silently can't work.
import 'server-only';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';

/**
 * Service-role client — **bypasses RLS**. Server-only.
 *
 * Used exclusively by ingestion, which writes to the global `jobs` table and
 * scores on behalf of users from a cron request that has no user session.
 * Never import this from a Client Component, and never use it to serve
 * user-facing reads without an explicit `user_id` filter.
 */
export function createServiceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY is not set. Ingestion needs it to write to the ' +
        'global jobs table. Copy it from Supabase > Project Settings > API keys.',
    );
  }

  return createSupabaseClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function hasServiceRole(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}
