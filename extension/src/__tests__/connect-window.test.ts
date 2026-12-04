import { describe, expect, it, vi } from 'vitest';
import { connectInWindow, type ConnectWindowDeps } from '../connect-window';

const REDIRECT = 'https://abc.extensions.allizom.org/';

function deps(over: Partial<ConnectWindowDeps> = {}): ConnectWindowDeps {
  return {
    connectUrl: 'https://weavio.app/extension/connect?redirect_uri=x',
    launch: vi.fn(async () => `${REDIRECT}#token=wv_ext_good`),
    verify: vi.fn(async () => ({ kind: 'ok' as const, email: 'a@example.com', name: null })),
    store: vi.fn(async () => {}),
    ...over,
  };
}

describe('connectInWindow', () => {
  it('keeps a token only after the API accepts it', async () => {
    const d = deps();
    expect(await connectInWindow(d)).toEqual({ ok: true, email: 'a@example.com' });
    expect(d.launch).toHaveBeenCalledWith('https://weavio.app/extension/connect?redirect_uri=x');
    expect(d.verify).toHaveBeenCalledWith('wv_ext_good');
    expect(d.store).toHaveBeenCalledWith('wv_ext_good');
  });

  it('keeps nothing when the window is closed', async () => {
    const d = deps({ launch: vi.fn(async () => Promise.reject(new Error('User cancelled or denied access.'))) });
    expect(await connectInWindow(d)).toEqual({ ok: false, error: 'unknown' });
    expect(d.store).not.toHaveBeenCalled();
  });

  it('keeps nothing when the window ends without a token', async () => {
    const d = deps({ launch: vi.fn(async () => REDIRECT) });
    expect(await connectInWindow(d)).toEqual({ ok: false, error: 'malformed' });
    expect(d.verify).not.toHaveBeenCalled();
  });

  it('keeps nothing the API turns down', async () => {
    const d = deps({ verify: vi.fn(async () => ({ kind: 'auth' as const })) });
    expect(await connectInWindow(d)).toEqual({ ok: false, error: 'auth' });
    expect(d.store).not.toHaveBeenCalled();
  });
});
