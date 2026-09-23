import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';

/**
 * The worker runs outside Next (GitHub Actions or a laptop), so it reads config
 * from the process environment. In CI those come from job secrets; for local dev
 * we fall back to .env.local without pulling in a dotenv dependency.
 */
function loadLocalEnvOnce(): void {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) return; // CI / already configured
  try {
    for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#') || !t.includes('=')) continue;
      const i = t.indexOf('=');
      const key = t.slice(0, i).trim();
      const value = t.slice(i + 1).trim().replace(/^["']|["']$/g, '');
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {
    // No .env.local — expected in CI, where env is provided directly.
  }
}

/**
 * Load `.env.local` into `process.env` for any key not already set. Local dev
 * only: in CI the file is absent and env comes from job secrets, which the
 * per-key guard below never overwrites. Use this from workers that need a key
 * but no Supabase client (e.g. the coach eval, which only calls Claude).
 */
export function loadLocalEnv(): void {
  try {
    for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#') || !t.includes('=')) continue;
      const i = t.indexOf('=');
      const key = t.slice(0, i).trim();
      const value = t.slice(i + 1).trim().replace(/^["']|["']$/g, '');
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {
    // No .env.local — expected in CI, where env is provided directly.
  }
}

/** Service-role client for the worker. Bypasses RLS; writes jobs + job_sources only. */
export function getWorkerClient(): SupabaseClient<Database> {
  loadLocalEnvOnce();
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      'Worker requires SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.',
    );
  }
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
