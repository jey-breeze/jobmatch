/**
 * Pure helpers for `npm run copy-to-staging` (worker/copy-to-staging.ts).
 * Kept apart from the script so the safety checks have unit tests.
 */

export interface DbTarget {
  url: string;
  key: string;
}

/**
 * The two databases the copy reads from and writes to. The source is the usual
 * worker pair (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY); the target is the
 * STAGING_ pair. Refuses to run when the target is missing or is the same
 * project as the source, so a misconfigured run can never write to live.
 */
export function copyTargets(env: Record<string, string | undefined>): {
  source: DbTarget;
  target: DbTarget;
} {
  const sourceUrl = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
  const sourceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const targetUrl = env.STAGING_SUPABASE_URL;
  const targetKey = env.STAGING_SUPABASE_SERVICE_ROLE_KEY;
  if (!sourceUrl || !sourceKey) {
    throw new Error('copy-to-staging needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (the live database).');
  }
  if (!targetUrl || !targetKey) {
    throw new Error(
      'copy-to-staging needs STAGING_SUPABASE_URL and STAGING_SUPABASE_SERVICE_ROLE_KEY (the staging database).',
    );
  }
  if (projectHost(sourceUrl) === projectHost(targetUrl)) {
    throw new Error('STAGING_SUPABASE_URL points at the same project as SUPABASE_URL. Refusing to copy.');
  }
  if (sourceKey === targetKey) {
    throw new Error('The staging service-role key is the live one. Refusing to copy.');
  }
  return { source: { url: sourceUrl, key: sourceKey }, target: { url: targetUrl, key: targetKey } };
}

function projectHost(url: string): string {
  return new URL(url).host.toLowerCase();
}

/** `--jobs N` from the command line: how many open listings to copy. */
export function parseJobCount(argv: string[], fallback: number): number {
  const flag = argv.indexOf('--jobs');
  if (flag === -1) return fallback;
  const n = Number.parseInt(argv[flag + 1] ?? '', 10);
  if (!Number.isFinite(n) || n < 1) throw new Error('--jobs needs a positive number.');
  return n;
}

/** Splits `items` into arrays of at most `size`. */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
