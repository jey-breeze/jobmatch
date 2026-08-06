import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@/lib/db';

/** Supabase client for Client Components. Runs as the signed-in user (RLS applies). */
export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
