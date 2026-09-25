/**
 * Concurrency for the global ingest (docs/INGEST-PLAN.md, PR 4): a rate gate
 * per platform, a worker pool that feeds it, and a semaphore that caps how
 * many boards write to the database at once.
 *
 * Everything takes a clock, so the tests drive time by hand.
 */

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Identifies the ingest to the job boards. Same as the discovery worker's. */
export const INGEST_USER_AGENT =
  'JobMatchBot/1.0 (personal job-aggregation project; +https://jobmatch-phi-azure.vercel.app)';

export interface RateGateOptions {
  clock?: Clock;
  /** The rate never halves below this. Default: an eighth of the starting rate. */
  floorPerSecond?: number;
  /** Consecutive 429s after which the gate trips and its pool stops starting boards. */
  tripAfter?: number;
}

/**
 * Spaces requests to one platform at most `perSecond` apart.
 *
 * `take()` reserves its slot synchronously before it waits, so any number of
 * concurrent callers get distinct, evenly spaced slots. (The worker's
 * `PoliteFetcher` reads the last request time and writes it after sleeping,
 * which lets concurrent callers go at once.)
 *
 * A 429 halves the rate for the rest of the run and pushes the next slot past
 * the server's Retry-After. Enough 429s in a row trip the gate: the board
 * isn't answering us, so its pool stops rather than keep asking.
 */
export class RateGate {
  private intervalMs: number;
  private readonly maxIntervalMs: number;
  private readonly tripAfter: number;
  private readonly clock: Clock;
  private nextAt = 0;
  private consecutiveThrottles = 0;
  requests = 0;
  throttled = 0;
  /** Total time callers spent waiting for their slot. */
  waitedMs = 0;

  constructor(perSecond: number, opts: RateGateOptions = {}) {
    if (!(perSecond > 0)) throw new Error(`RateGate: rate must be above 0, got ${perSecond}`);
    this.clock = opts.clock ?? realClock;
    this.intervalMs = 1000 / perSecond;
    this.maxIntervalMs = 1000 / (opts.floorPerSecond ?? perSecond / 8);
    this.tripAfter = opts.tripAfter ?? 5;
  }

  get perSecond(): number {
    return 1000 / this.intervalMs;
  }

  get tripped(): boolean {
    return this.consecutiveThrottles >= this.tripAfter;
  }

  async take(): Promise<void> {
    const now = this.clock.now();
    const at = Math.max(now, this.nextAt);
    this.nextAt = at + this.intervalMs;
    this.requests++;
    if (at > now) {
      this.waitedMs += at - now;
      await this.clock.sleep(at - now);
    }
  }

  /** A 429: slow down for the rest of the run, and wait out Retry-After. */
  throttle(retryAfterMs: number | null): void {
    this.throttled++;
    this.consecutiveThrottles++;
    this.intervalMs = Math.min(this.intervalMs * 2, this.maxIntervalMs);
    const now = this.clock.now();
    this.nextAt = Math.max(this.nextAt, now + (retryAfterMs ?? this.intervalMs));
  }

  /** Any answer that isn't a 429 resets the trip count. */
  ok(): void {
    this.consecutiveThrottles = 0;
  }
}

/**
 * Milliseconds a Retry-After header asks for: either delay-seconds or an HTTP
 * date. Null when absent or unreadable.
 */
export function retryAfterMs(header: string | null, now: number): number | null {
  if (header === null || header.trim() === '') return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1000 : null;
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

export interface GatedFetchOptions {
  clock?: Clock;
  /** Times a 429 is retried before its response is returned to the adapter. */
  maxRetries?: number;
  /** A Retry-After longer than this isn't waited for; the 429 goes back to the adapter. */
  maxWaitMs?: number;
  userAgent?: string;
}

/**
 * A `fetch` for adapters that goes through `gate`. A 429 slows the gate and is
 * retried a couple of times; if it persists, the adapter sees it and the board
 * fails as transient (it backs off, and never counts toward "gone").
 */
export function gatedFetch(
  gate: RateGate,
  base: typeof fetch = fetch,
  opts: GatedFetchOptions = {},
): typeof fetch {
  const clock = opts.clock ?? realClock;
  const maxRetries = opts.maxRetries ?? 2;
  const maxWaitMs = opts.maxWaitMs ?? 60_000;
  const userAgent = opts.userAgent ?? INGEST_USER_AGENT;

  return async (input, init) => {
    const headers = new Headers(init?.headers);
    if (!headers.has('user-agent')) headers.set('user-agent', userAgent);
    for (let attempt = 0; ; attempt++) {
      await gate.take();
      const res = await base(input, { ...init, headers });
      if (res.status !== 429) {
        gate.ok();
        return res;
      }
      const wait = retryAfterMs(res.headers.get('retry-after'), clock.now());
      gate.throttle(wait);
      if (attempt >= maxRetries || (wait !== null && wait > maxWaitMs)) return res;
      // Free the connection; this response is being replaced.
      await res.body?.cancel();
    }
  };
}

/** At most `lanes` callers inside `run` at once; the rest wait their turn, in order. */
export class Semaphore {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  /** Total time callers spent waiting for a lane. */
  waitedMs = 0;

  constructor(
    private readonly lanes: number,
    private readonly clock: Clock = realClock,
  ) {
    if (!(lanes >= 1)) throw new Error(`Semaphore: need at least 1 lane, got ${lanes}`);
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.lanes) {
      const queuedAt = this.clock.now();
      await new Promise<void>((resolve) => this.waiting.push(resolve));
      this.waitedMs += this.clock.now() - queuedAt;
    } else {
      this.active++;
    }
    try {
      return await fn();
    } finally {
      const next = this.waiting.shift();
      // Hand the lane straight to the next waiter; `active` stays the same.
      if (next) next();
      else this.active--;
    }
  }
}

/**
 * Runs `task` over `items` with `workers` of them in flight, taking items in
 * order. Before starting each item a worker checks `shouldStop`; once it says
 * stop, no new item starts and the ones in flight finish. Returns the results
 * of the items that ran, in the order they finished.
 */
export async function runPool<T, R>(
  items: readonly T[],
  workers: number,
  task: (item: T) => Promise<R>,
  shouldStop: () => boolean = () => false,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length && !shouldStop()) {
      const item = items[next++];
      results.push(await task(item));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(workers, items.length)) }, worker));
  return results;
}

/** The p-th percentile (0 to 100) of `values`, nearest rank. Null when empty. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}
