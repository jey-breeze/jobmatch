import { describe, expect, it } from 'vitest';
import { fetchMe } from '../api';

const BASE = 'https://weave.example';
const TOKEN = `wv_ext_${'a'.repeat(43)}`;

function respond(status: number, body: unknown): typeof fetch {
  return (async () =>
    ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    }) as Response) as typeof fetch;
}

describe('fetchMe', () => {
  it('returns the account on success, sending the token and no cookies', async () => {
    let seen: { url: string; init?: RequestInit } | null = null;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen = { url, init };
      return { ok: true, status: 200, json: async () => ({ ok: true, email: 'a@b.co', name: 'Ann' }) } as Response;
    }) as typeof fetch;

    expect(await fetchMe(BASE, TOKEN, fetchImpl)).toEqual({ kind: 'ok', email: 'a@b.co', name: 'Ann' });
    expect(seen).not.toBeNull();
    expect(seen!.url).toBe(`${BASE}/api/ext/me`);
    expect((seen!.init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(seen!.init?.credentials).toBe('omit');
  });

  it('rejects a malformed token without making a request', async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return {} as Response;
    }) as typeof fetch;
    expect(await fetchMe(BASE, 'not-a-token', fetchImpl)).toEqual({ kind: 'malformed' });
    expect(called).toBe(false);
  });

  it('maps a 401 to auth', async () => {
    expect(await fetchMe(BASE, TOKEN, respond(401, { ok: false, error: 'auth' }))).toEqual({ kind: 'auth' });
  });

  it('maps a thrown fetch to network', async () => {
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    expect(await fetchMe(BASE, TOKEN, offline)).toEqual({ kind: 'network' });
  });

  it('maps other failures and unexpected bodies to server', async () => {
    expect(await fetchMe(BASE, TOKEN, respond(503, { ok: false }))).toEqual({ kind: 'server' });
    expect(await fetchMe(BASE, TOKEN, respond(200, { ok: false }))).toEqual({ kind: 'server' });
    const badJson = (async () =>
      ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } }) as unknown as Response) as typeof fetch;
    expect(await fetchMe(BASE, TOKEN, badJson)).toEqual({ kind: 'server' });
  });

  it('treats missing email and name as null', async () => {
    expect(await fetchMe(BASE, TOKEN, respond(200, { ok: true }))).toEqual({ kind: 'ok', email: null, name: null });
  });
});
