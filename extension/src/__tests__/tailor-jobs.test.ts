import { describe, expect, it, vi } from 'vitest';
import type { TailorResult } from '../api';
import {
  fromBase64,
  isActive,
  readPrefs,
  runTailor,
  STALE_RUNNING_MS,
  toBase64,
  type TailorDeps,
  type TailorJob,
} from '../tailor-jobs';

const REQUEST = { jobId: 'job-1', format: 'pdf' as const, mode: 'polish' as const };

function deps(result: TailorResult, overrides: Partial<TailorDeps> = {}) {
  const store = new Map<string, TailorJob>();
  const writes: TailorJob[] = [];
  const d: TailorDeps = {
    token: async () => 'wv_ext_token',
    tailor: vi.fn(async () => result),
    read: async (id) => store.get(id) ?? null,
    write: async (id, job) => {
      store.set(id, job);
      writes.push(job);
    },
    now: () => 1_000,
    ...overrides,
  };
  return { d, store, writes };
}

describe('runTailor', () => {
  it('records running, then the finished file', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.4 résumé');
    const { d, writes } = deps({ kind: 'ok', file: { bytes, filename: 'A_Resume.pdf', mime: 'application/pdf', atsScore: 77 } });
    expect(await runTailor(REQUEST, d)).toBe(true);
    expect(writes.map((w) => w.status)).toEqual(['running', 'done']);
    const done = writes[1];
    if (done.status !== 'done') throw new Error('not done');
    expect(done).toMatchObject({ filename: 'A_Resume.pdf', atsScore: 77, format: 'pdf', mode: 'polish' });
    expect(new TextDecoder().decode(fromBase64(done.data))).toBe('%PDF-1.4 résumé');
    expect(d.tailor).toHaveBeenCalledWith('wv_ext_token', REQUEST);
  });

  it('never runs two tailors for one job at once', async () => {
    const { d, store } = deps({ kind: 'network' });
    store.set('job-1', { status: 'running', format: 'pdf', mode: 'polish', startedAt: 900 });
    expect(await runTailor(REQUEST, d)).toBe(false);
    expect(d.tailor).not.toHaveBeenCalled();
  });

  it('retries a run that was cut off long ago', async () => {
    const { d, store } = deps({ kind: 'network' }, { now: () => 1_000 + STALE_RUNNING_MS + 1 });
    store.set('job-1', { status: 'running', format: 'pdf', mode: 'polish', startedAt: 1_000 });
    expect(await runTailor(REQUEST, d)).toBe(true);
    expect(d.tailor).toHaveBeenCalledOnce();
  });

  it("keeps Weavio's refusal code for the popup to act on", async () => {
    const { d, writes } = deps({ kind: 'rejected', code: 'upgrade', message: 'Part of Weavio Pro.' });
    await runTailor(REQUEST, d);
    expect(writes.at(-1)).toMatchObject({ status: 'failed', code: 'upgrade', message: 'Part of Weavio Pro.' });
  });

  it('fails plainly with no token, offline, or on a server error', async () => {
    const noToken = deps({ kind: 'network' }, { token: async () => null });
    await runTailor(REQUEST, noToken.d);
    expect(noToken.writes.at(-1)).toMatchObject({ status: 'failed', code: 'auth' });
    expect(noToken.d.tailor).not.toHaveBeenCalled();

    const offline = deps({ kind: 'network' });
    await runTailor(REQUEST, offline.d);
    expect(offline.writes.at(-1)).toMatchObject({ status: 'failed', code: 'network' });

    const server = deps({ kind: 'server', message: 'Tailoring didn’t finish.', ref: 'a1b2c3d4e5f6' });
    await runTailor(REQUEST, server.d);
    expect(server.writes.at(-1)).toMatchObject({
      status: 'failed',
      code: 'server',
      message: 'Tailoring didn’t finish. (Reference a1b2c3d4e5f6)',
    });
  });
});

describe('helpers', () => {
  it('treats only a recent running job as active', () => {
    const running: TailorJob = { status: 'running', format: 'pdf', mode: 'polish', startedAt: 0 };
    expect(isActive(running, 1_000)).toBe(true);
    expect(isActive(running, STALE_RUNNING_MS + 1)).toBe(false);
    expect(isActive(null, 0)).toBe(false);
  });

  it('round-trips bytes through base64, including large files', () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => i % 256);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });

  it('reads saved preferences, defaulting to PDF and a light polish', () => {
    expect(readPrefs(undefined)).toEqual({ format: 'pdf', mode: 'polish' });
    expect(readPrefs({ format: 'docx', mode: 'rewrite' })).toEqual({ format: 'docx', mode: 'rewrite' });
    expect(readPrefs({ format: 'rtf', mode: 7 })).toEqual({ format: 'pdf', mode: 'polish' });
  });
});
