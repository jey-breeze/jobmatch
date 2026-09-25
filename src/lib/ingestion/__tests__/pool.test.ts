import { describe, expect, it } from 'vitest';
import {
  gatedFetch,
  INGEST_USER_AGENT,
  percentile,
  RateGate,
  retryAfterMs,
  runPool,
  Semaphore,
  type Clock,
} from '../pool';
import { DEFAULT_PLATFORM_RATES, parsePlatformRates } from '../runner';

/** Time stands still unless a test moves it; sleeps are recorded, not waited. */
function fakeClock(start = 0) {
  let t = start;
  const sleeps: number[] = [];
  const clock: Clock = {
    now: () => t,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  };
  return { clock, sleeps, advance: (ms: number) => (t += ms) };
}

function response(status: number, headers: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : 'body', { status, headers });
}

describe('RateGate', () => {
  it('gives concurrent callers distinct, evenly spaced slots', async () => {
    const { clock, sleeps } = fakeClock();
    const gate = new RateGate(2, { clock });

    await Promise.all(Array.from({ length: 5 }, () => gate.take()));

    // 2 a second: slots at 0, 500, 1000, 1500 and 2000 ms. The first goes now.
    expect(sleeps).toEqual([500, 1000, 1500, 2000]);
    expect(gate.requests).toBe(5);
    expect(gate.waitedMs).toBe(5000);
  });

  it('does not wait when the next slot has already passed', async () => {
    const { clock, sleeps, advance } = fakeClock();
    const gate = new RateGate(2, { clock });
    await gate.take();
    advance(2_000);
    await gate.take();
    expect(sleeps).toEqual([]);
  });

  it('halves the rate on a 429 and waits out Retry-After', async () => {
    const { clock, sleeps } = fakeClock();
    const gate = new RateGate(2, { clock });
    await gate.take(); // slot 0; next at 500

    gate.throttle(10_000);
    expect(gate.perSecond).toBe(1);
    expect(gate.throttled).toBe(1);

    await gate.take();
    expect(sleeps).toEqual([10_000]);
  });

  it('never slows below its floor', () => {
    const gate = new RateGate(2, { clock: fakeClock().clock, floorPerSecond: 0.5, tripAfter: 100 });
    for (let i = 0; i < 10; i++) gate.throttle(null);
    expect(gate.perSecond).toBe(0.5);
  });

  it('trips after enough 429s in a row, and any other answer resets the count', () => {
    const gate = new RateGate(2, { clock: fakeClock().clock, tripAfter: 3 });
    gate.throttle(null);
    gate.throttle(null);
    gate.ok();
    gate.throttle(null);
    gate.throttle(null);
    expect(gate.tripped).toBe(false);
    gate.throttle(null);
    expect(gate.tripped).toBe(true);
  });

  it('refuses a rate of zero', () => {
    expect(() => new RateGate(0)).toThrow();
  });
});

describe('retryAfterMs', () => {
  it('reads delay-seconds', () => {
    expect(retryAfterMs('30', 0)).toBe(30_000);
    expect(retryAfterMs('0', 0)).toBe(0);
  });

  it('reads an HTTP date relative to now', () => {
    const now = Date.parse('2026-09-25T00:00:00Z');
    expect(retryAfterMs('Thu, 25 Sep 2026 00:00:20 GMT', now)).toBe(20_000);
    expect(retryAfterMs('Wed, 24 Sep 2026 23:00:00 GMT', now)).toBe(0);
  });

  it('is null when absent or unreadable', () => {
    expect(retryAfterMs(null, 0)).toBeNull();
    expect(retryAfterMs('', 0)).toBeNull();
    expect(retryAfterMs('soon', 0)).toBeNull();
    expect(retryAfterMs('-5', 0)).toBeNull();
  });
});

describe('gatedFetch', () => {
  it('retries a 429 through the gate, then returns the good answer', async () => {
    const { clock } = fakeClock();
    const gate = new RateGate(2, { clock });
    const answers = [response(429, { 'retry-after': '1' }), response(200)];
    const calls: RequestInit[] = [];
    const base = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init ?? {});
      return answers.shift() ?? response(500);
    }) as typeof fetch;

    const res = await gatedFetch(gate, base, { clock })('https://boards-api.greenhouse.io/v1/boards/acme/jobs');

    expect(res.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(gate.throttled).toBe(1);
    expect(gate.tripped).toBe(false);
  });

  it('hands the 429 to the adapter once retries run out', async () => {
    const { clock } = fakeClock();
    const gate = new RateGate(2, { clock });
    let calls = 0;
    const base = (async () => {
      calls++;
      return response(429);
    }) as typeof fetch;

    const res = await gatedFetch(gate, base, { clock, maxRetries: 2 })('https://api.lever.co/v0/postings/acme');

    expect(res.status).toBe(429);
    expect(calls).toBe(3);
    expect(gate.throttled).toBe(3);
  });

  it("doesn't wait out a Retry-After longer than it's allowed to", async () => {
    const { clock } = fakeClock();
    const gate = new RateGate(2, { clock });
    let calls = 0;
    const base = (async () => {
      calls++;
      return response(429, { 'retry-after': '3600' });
    }) as typeof fetch;

    const res = await gatedFetch(gate, base, { clock, maxWaitMs: 60_000 })('https://api.ashbyhq.com/x');

    expect(res.status).toBe(429);
    expect(calls).toBe(1);
  });

  it('identifies itself, without overriding a caller that set its own agent', async () => {
    const gate = new RateGate(100, { clock: fakeClock().clock });
    const agents: Array<string | null> = [];
    const base = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      agents.push(new Headers(init?.headers).get('user-agent'));
      return response(200);
    }) as typeof fetch;
    const f = gatedFetch(gate, base);

    await f('https://example.com/a');
    await f('https://example.com/b', { headers: { 'User-Agent': 'custom' } });

    expect(agents).toEqual([INGEST_USER_AGENT, 'custom']);
  });
});

describe('Semaphore', () => {
  it('never lets more than its lanes run at once, and serves waiters in order', async () => {
    const lanes = new Semaphore(2);
    let active = 0;
    let peak = 0;
    const order: number[] = [];
    const release: Array<() => void> = [];

    const tasks = [0, 1, 2, 3, 4].map((i) =>
      lanes.run(async () => {
        active++;
        peak = Math.max(peak, active);
        order.push(i);
        await new Promise<void>((resolve) => release.push(resolve));
        active--;
      }),
    );

    // Let the first two start, then release one at a time.
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 0));
      release.shift()?.();
    }
    await Promise.all(tasks);

    expect(peak).toBe(2);
    expect(order).toEqual([0, 1, 2, 3, 4]);
  });

  it('frees the lane when the task throws', async () => {
    const lanes = new Semaphore(1);
    await expect(lanes.run(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(lanes.run(async () => 'next')).resolves.toBe('next');
  });
});

describe('runPool', () => {
  it('runs every item with the given number in flight', async () => {
    let active = 0;
    let peak = 0;
    const results = await runPool([1, 2, 3, 4, 5, 6], 3, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 1));
      active--;
      return n * 10;
    });
    expect(results.sort((a, b) => a - b)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(peak).toBe(3);
  });

  it('starts items in order and none once told to stop', async () => {
    const started: number[] = [];
    const results = await runPool(
      [1, 2, 3, 4, 5],
      1,
      async (n) => {
        started.push(n);
        return n;
      },
      () => started.length >= 2,
    );
    expect(started).toEqual([1, 2]);
    expect(results).toEqual([1, 2]);
  });

  it('handles an empty list', async () => {
    expect(await runPool([], 4, async (n: number) => n)).toEqual([]);
  });
});

describe('percentile', () => {
  it('takes the nearest rank', () => {
    expect(percentile([5, 1, 4, 2, 3], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    expect(percentile([7], 99)).toBe(7);
  });

  it('is null for no values', () => {
    expect(percentile([], 50)).toBeNull();
  });
});

describe('parsePlatformRates', () => {
  it('uses the decided starting rates when unset', () => {
    const { rates, ignored } = parsePlatformRates(undefined);
    expect(rates).toEqual(DEFAULT_PLATFORM_RATES);
    expect(rates.greenhouse.perSecond).toBe(2);
    expect(rates.ashby.perSecond).toBe(1.5);
    expect(rates.lever.perSecond).toBe(0.5);
    expect(ignored).toEqual([]);
  });

  it('raises a rate and scales its workers with it', () => {
    const { rates } = parsePlatformRates('greenhouse=4, lever=1');
    expect(rates.greenhouse).toEqual({ perSecond: 4, workers: 12 });
    expect(rates.lever).toEqual({ perSecond: 1, workers: 4 });
    expect(rates.ashby).toEqual(DEFAULT_PLATFORM_RATES.ashby);
  });

  it('never gives a lowered rate fewer workers than the default', () => {
    expect(parsePlatformRates('greenhouse=1').rates.greenhouse).toEqual({ perSecond: 1, workers: 6 });
  });

  it('ignores what it cannot read, and says so', () => {
    const { rates, ignored } = parsePlatformRates('greenhouse=fast,nosuch=2,ashby=0,lever=99,=3');
    expect(rates).toEqual(DEFAULT_PLATFORM_RATES);
    expect(ignored).toEqual(['greenhouse=fast', 'nosuch=2', 'ashby=0', 'lever=99', '=3']);
  });
});
