import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REQUEST_ID_HEADER } from '../protocol';
import type { ExtContext } from '../route';

const authenticateExt = vi.fn();
vi.mock('../auth', () => ({ authenticateExt: (...a: unknown[]) => authenticateExt(...a) }));

const { extRoute, RATE_LIMITS } = await import('../route');

const rpc = vi.fn();
const request = () => new NextRequest('https://weave.example/api/ext/track', { method: 'POST' });

let errors: ReturnType<typeof vi.spyOn>;
let warnings: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  authenticateExt.mockResolvedValue({ ok: true, userId: 'user-1', supabase: { rpc } });
  rpc.mockResolvedValue({ data: [{ allowed: true, retry_after: 0 }], error: null });
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  errors.mockRestore();
  warnings.mockRestore();
});

describe('extRoute', () => {
  it('runs the handler as the token user and tags the response with a request id', async () => {
    const handler = vi.fn<(request: NextRequest, ctx: ExtContext) => Promise<NextResponse>>(async () =>
      NextResponse.json({ ok: true }),
    );
    const res = await extRoute('track', 'track', handler)(request());

    expect(res.status).toBe(200);
    const id = res.headers.get(REQUEST_ID_HEADER);
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    expect(handler.mock.calls[0][1]).toMatchObject({ userId: 'user-1', requestId: id });
    expect(authenticateExt.mock.calls[0][1]).toBe(id);
    expect(rpc).toHaveBeenCalledWith('hit_extension_rate_limit', {
      p_user_id: 'user-1',
      p_bucket: 'track',
      p_limit: RATE_LIMITS.track.limit,
      p_window_seconds: RATE_LIMITS.track.windowSeconds,
    });
  });

  it('passes an auth failure through, still tagged, without counting it', async () => {
    authenticateExt.mockResolvedValue({ ok: false, response: NextResponse.json({ ok: false, error: 'auth' }, { status: 401 }) });
    const handler = vi.fn();
    const res = await extRoute('me', 'read', handler)(request());

    expect(res.status).toBe(401);
    expect(res.headers.get(REQUEST_ID_HEADER)).toMatch(/^[0-9a-f]{12}$/);
    expect(rpc).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it('refuses over the limit with 429, Retry-After and a message in minutes', async () => {
    rpc.mockResolvedValue({ data: [{ allowed: false, retry_after: 1500 }], error: null });
    const handler = vi.fn();
    const res = await extRoute('capture', 'capture', handler)(request());

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('1500');
    expect(await res.json()).toEqual({
      ok: false,
      error: 'rate_limited',
      message: "That's more requests than Weavio allows in an hour. Try again in 25 minutes.",
    });
    expect(handler).not.toHaveBeenCalled();
    expect(warnings).toHaveBeenCalled();
  });

  it('lets the request through when the counter fails, and logs it', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'connection reset' } });
    const res = await extRoute('track', 'track', async () => NextResponse.json({ ok: true }))(request());

    expect(res.status).toBe(200);
    expect(String(errors.mock.calls[0][0])).toContain('rate limit check failed, allowing: connection reset');
  });

  it('turns a thrown error into a tagged 500 and logs it with the request id and user', async () => {
    const res = await extRoute('tailor', 'tailor', async () => {
      throw new Error('boom');
    })(request());

    expect(res.status).toBe(500);
    const id = res.headers.get(REQUEST_ID_HEADER);
    expect(await res.json()).toMatchObject({ ok: false, error: 'server' });
    expect(errors.mock.calls[0][0]).toBe(`[ext-tailor] ${id} user=user-1 unhandled error`);
  });
});
