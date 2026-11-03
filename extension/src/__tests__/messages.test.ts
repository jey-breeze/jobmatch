import { describe, expect, it } from 'vitest';
import { handleExternalMessage, type MessageDeps } from '../messages';
import { MSG_CONNECT, MSG_PING } from '../../../src/lib/ext/protocol';

const ORIGIN = 'https://weave.example';
const TOKEN = `wv_ext_${'b'.repeat(43)}`;

function deps(overrides: Partial<MessageDeps> = {}): MessageDeps & { stored: string[] } {
  const stored: string[] = [];
  return {
    origin: ORIGIN,
    version: '9.9.9',
    verify: async () => ({ kind: 'ok', email: 'a@b.co', name: null }),
    store: async (t) => {
      stored.push(t);
    },
    stored,
    ...overrides,
  };
}

describe('handleExternalMessage', () => {
  it('rejects any sender that is not the Weavio origin, before doing anything', async () => {
    const d = deps();
    const res = await handleExternalMessage({ type: MSG_CONNECT, token: TOKEN }, 'https://evil.example', d);
    expect(res).toEqual({ ok: false, error: 'origin' });
    expect(d.stored).toEqual([]);
    expect(await handleExternalMessage({ type: MSG_PING }, undefined, d)).toEqual({ ok: false, error: 'origin' });
  });

  it('answers a ping with the extension version', async () => {
    expect(await handleExternalMessage({ type: MSG_PING }, ORIGIN, deps())).toEqual({ ok: true, version: '9.9.9' });
  });

  it('stores a connect token only after it verifies, and returns the email', async () => {
    const d = deps();
    expect(await handleExternalMessage({ type: MSG_CONNECT, token: ` ${TOKEN} ` }, ORIGIN, d)).toEqual({
      ok: true,
      email: 'a@b.co',
    });
    expect(d.stored).toEqual([TOKEN]);
  });

  it('does not store a token that fails verification', async () => {
    const d = deps({ verify: async () => ({ kind: 'auth' }) });
    expect(await handleExternalMessage({ type: MSG_CONNECT, token: TOKEN }, ORIGIN, d)).toEqual({
      ok: false,
      error: 'auth',
    });
    expect(d.stored).toEqual([]);
  });

  it('rejects a connect without a string token, and unknown messages', async () => {
    const d = deps();
    expect(await handleExternalMessage({ type: MSG_CONNECT, token: 42 }, ORIGIN, d)).toEqual({
      ok: false,
      error: 'malformed',
    });
    expect(await handleExternalMessage({ type: 'weave:nope' }, ORIGIN, d)).toEqual({ ok: false, error: 'unknown' });
    expect(await handleExternalMessage(null, ORIGIN, d)).toEqual({ ok: false, error: 'unknown' });
    expect(d.stored).toEqual([]);
  });
});
