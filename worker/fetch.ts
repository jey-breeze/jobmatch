/**
 * Polite fetch for the worker (WORKER-SPEC §5).
 *
 * Adapters already accept an injected `fetch` via `ctx.fetch`, so throttling
 * drops in with no adapter changes — pass `politeFetcher.fetch`. Requirements:
 * per-domain rate budget (not global), a few seconds between same-domain
 * requests with jitter, a descriptive User-Agent, exponential backoff on
 * 429/5xx honoring Retry-After, and a hard retry cap.
 */

const DEFAULT_UA =
  'JobMatchBot/1.0 (personal job-aggregation project; +https://jobmatch-phi-azure.vercel.app)';

export interface PoliteFetchOptions {
  /** Minimum ms between requests to the same host. */
  minIntervalMs?: number;
  /** Extra random 0..jitterMs added to each wait. */
  jitterMs?: number;
  /** Max retries on 429/5xx / network error. */
  maxRetries?: number;
  userAgent?: string;
}

/** Exponential backoff with a cap. Pure — unit-tested. */
export function backoffDelayMs(attempt: number, baseMs = 1000, capMs = 30000): number {
  return Math.min(capMs, baseMs * 2 ** attempt);
}

/**
 * How long to wait before the next request to a host, given when it was last
 * hit. Pure — unit-tested. Jitter is added by the caller so this stays
 * deterministic.
 */
export function throttleWaitMs(lastRequestAt: number | undefined, now: number, minIntervalMs: number): number {
  if (lastRequestAt === undefined) return 0;
  const elapsed = now - lastRequestAt;
  return elapsed >= minIntervalMs ? 0 : minIntervalMs - elapsed;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class PoliteFetcher {
  private readonly minIntervalMs: number;
  private readonly jitterMs: number;
  private readonly maxRetries: number;
  private readonly userAgent: string;
  private readonly lastByHost = new Map<string, number>();

  constructor(opts: PoliteFetchOptions = {}) {
    this.minIntervalMs = opts.minIntervalMs ?? 6000;
    this.jitterMs = opts.jitterMs ?? 2000;
    this.maxRetries = opts.maxRetries ?? 4;
    this.userAgent = opts.userAgent ?? DEFAULT_UA;
    // Bind so it can be passed straight to adapters as ctx.fetch.
    this.fetch = this.fetch.bind(this);
  }

  async fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = typeof input === 'string' ? input : input.toString();
    const host = hostOf(url);

    for (let attempt = 0; ; attempt++) {
      // Per-host throttle.
      const wait = throttleWaitMs(this.lastByHost.get(host), Date.now(), this.minIntervalMs);
      if (wait > 0) await sleep(wait + Math.random() * this.jitterMs);
      this.lastByHost.set(host, Date.now());

      let res: Response;
      try {
        res = await fetch(input, {
          ...init,
          headers: { 'User-Agent': this.userAgent, ...(init?.headers ?? {}) },
        });
      } catch (err) {
        if (attempt >= this.maxRetries) throw err;
        await sleep(backoffDelayMs(attempt));
        continue;
      }

      // Retry on rate-limit / server error, honoring Retry-After when present.
      if ((res.status === 429 || res.status >= 500) && attempt < this.maxRetries) {
        const retryAfter = Number(res.headers.get('retry-after'));
        const delay = Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : backoffDelayMs(attempt);
        await sleep(delay);
        continue;
      }

      return res;
    }
  }
}
