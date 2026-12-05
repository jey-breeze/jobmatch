import { describe, expect, it } from 'vitest';
import { fetchMe, fetchProfile, saveJob, tailorResume, trackJob, withReference } from '../api';

const BASE = 'https://weave.example';
const TOKEN = `wv_ext_${'a'.repeat(43)}`;

function respond(status: number, body: unknown, headers: Record<string, string> = {}): typeof fetch {
  return (async () =>
    ({
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(headers),
      json: async () => body,
    }) as Response) as typeof fetch;
}

const REF = { 'X-Weave-Request-Id': 'a1b2c3d4e5f6' };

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

  it('maps other failures and unexpected bodies to server, with the message and request id', async () => {
    expect(await fetchMe(BASE, TOKEN, respond(503, { ok: false, message: 'Weavio is briefly unavailable.' }, REF))).toEqual({
      kind: 'server',
      message: 'Weavio is briefly unavailable.',
      ref: 'a1b2c3d4e5f6',
    });
    expect(await fetchMe(BASE, TOKEN, respond(200, { ok: false }))).toEqual({ kind: 'server', message: null, ref: null });
    expect(await fetchMe(BASE, TOKEN, respond(200, null))).toEqual({ kind: 'server', message: null, ref: null });
    const badJson = (async () =>
      ({ ok: true, status: 200, headers: new Headers(), json: async () => { throw new SyntaxError('bad'); } }) as unknown as Response) as typeof fetch;
    expect(await fetchMe(BASE, TOKEN, badJson)).toEqual({ kind: 'server', message: null, ref: null });
  });

  it('treats missing email and name as null', async () => {
    expect(await fetchMe(BASE, TOKEN, respond(200, { ok: true }))).toEqual({ kind: 'ok', email: null, name: null });
  });
});

describe('saveJob and trackJob', () => {
  const PAGE = { url: 'https://jobs.lever.co/acme/1', docTitle: 'x', ogTitle: null, ogSiteName: null, h1: null, jsonLd: [], mainText: 'x' };
  const SAVED = {
    ok: true, jobId: 'j1', score: 64, alreadyExisted: false, title: 'PM', company: 'Acme', location: null,
    looksLikeJob: true, extraction: 'structured', status: 'pending', trackerStage: null,
  };

  it('posts the page with the token and no cookies, and returns the saved job', async () => {
    let seen: { url: string; init?: RequestInit } | null = null;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen = { url, init };
      return { ok: true, status: 200, headers: new Headers(), json: async () => SAVED } as Response;
    }) as typeof fetch;
    expect(await saveJob(BASE, TOKEN, PAGE, fetchImpl)).toEqual({ kind: 'ok', saved: SAVED });
    expect(seen!.url).toBe(`${BASE}/api/ext/capture`);
    expect(seen!.init?.method).toBe('POST');
    expect(seen!.init?.credentials).toBe('omit');
    expect((seen!.init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(String(seen!.init?.body))).toEqual({ page: PAGE });
  });

  it("sends the person's own fields with the page when there are any", async () => {
    let body: unknown = null;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return { ok: true, status: 200, headers: new Headers(), json: async () => SAVED } as Response;
    }) as typeof fetch;
    await saveJob(BASE, TOKEN, PAGE, fetchImpl, { title: 'Engagement Associate', company: 'Aleph' });
    expect(body).toEqual({ page: PAGE, edits: { title: 'Engagement Associate', company: 'Aleph' } });
  });

  it('turns failures into something the popup can act on', async () => {
    expect(await saveJob(BASE, TOKEN, PAGE, respond(401, { ok: false, error: 'auth' }))).toEqual({ kind: 'auth' });
    expect(
      await saveJob(BASE, TOKEN, PAGE, respond(422, { ok: false, error: 'no_title', message: 'No title.' })),
    ).toEqual({ kind: 'rejected', message: 'No title.', code: 'no_title' });
    expect(await saveJob(BASE, TOKEN, PAGE, respond(500, { ok: false, message: 'Try again.' }, REF))).toEqual({
      kind: 'server',
      message: 'Try again.',
      ref: 'a1b2c3d4e5f6',
    });
    expect(await saveJob(BASE, TOKEN, PAGE, respond(502, 'not json'))).toEqual({ kind: 'server', message: null, ref: null });
    expect(
      await saveJob(BASE, TOKEN, PAGE, respond(429, { ok: false, error: 'rate_limited', message: 'Try again in 25 minutes.' })),
    ).toEqual({ kind: 'rejected', message: 'Try again in 25 minutes.', code: 'rate_limited' });
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    expect(await saveJob(BASE, TOKEN, PAGE, offline)).toEqual({ kind: 'network' });
  });

  it('tracks a job and returns the stage Weavio settled on', async () => {
    let body: unknown = null;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ ok: true, stage: 'interview', recorded: false }) } as Response;
    }) as typeof fetch;
    expect(await trackJob(BASE, TOKEN, 'j1', 'applied', fetchImpl)).toEqual({
      kind: 'ok',
      tracked: { ok: true, stage: 'interview', recorded: false },
    });
    expect(body).toEqual({ jobId: 'j1', stage: 'applied' });
    expect(await trackJob(BASE, TOKEN, 'j1', 'saved', respond(404, { ok: false, message: 'Save it first.' }))).toEqual({
      kind: 'rejected',
      message: 'Save it first.',
      code: null,
    });
  });
});

describe('tailorResume', () => {
  it('returns the file with its name and ATS score from the headers', async () => {
    let body: unknown = null;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(new Uint8Array([37, 80, 68, 70]), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf', 'X-Weave-Filename': 'J_Resume_Acme.pdf', 'X-Weave-Ats-Score': '72' },
      });
    }) as typeof fetch;
    const result = await tailorResume(BASE, TOKEN, { jobId: 'j1', mode: 'polish', format: 'pdf' }, fetchImpl);
    expect(result).toEqual({
      kind: 'ok',
      file: { bytes: new Uint8Array([37, 80, 68, 70]), filename: 'J_Resume_Acme.pdf', mime: 'application/pdf', atsScore: 72 },
    });
    // The browser's time zone rides along so the file's month is the user's.
    expect(body).toEqual({
      jobId: 'j1',
      mode: 'polish',
      format: 'pdf',
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  });

  it("passes Weavio's refusal code through", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ ok: false, error: 'upgrade', message: 'Part of Weavio Pro.' }), { status: 402 })) as typeof fetch;
    expect(await tailorResume(BASE, TOKEN, { jobId: 'j1', mode: 'polish', format: 'pdf' }, fetchImpl)).toEqual({
      kind: 'rejected',
      code: 'upgrade',
      message: 'Part of Weavio Pro.',
    });
  });
});

describe('fetchProfile', () => {
  it('returns the profile, or null when none is saved', async () => {
    const profile = { first_name: 'Ann', eeo_decline: false };
    expect(await fetchProfile(BASE, TOKEN, respond(200, { ok: true, profile }))).toEqual({ kind: 'ok', profile });
    expect(await fetchProfile(BASE, TOKEN, respond(200, { ok: true, profile: null }))).toEqual({ kind: 'ok', profile: null });
  });

  it('reports a dead token, an outage and a malformed answer', async () => {
    expect(await fetchProfile(BASE, TOKEN, respond(401, { ok: false, error: 'auth' }))).toEqual({ kind: 'auth' });
    expect(await fetchProfile(BASE, TOKEN, (async () => { throw new TypeError('offline'); }) as typeof fetch)).toEqual({ kind: 'network' });
    expect(await fetchProfile(BASE, TOKEN, respond(200, { ok: true }))).toMatchObject({ kind: 'server' });
    expect(await fetchProfile(BASE, TOKEN, respond(500, { ok: false, error: 'server', message: 'Nope.' }))).toEqual({
      kind: 'server',
      message: 'Nope.',
      ref: null,
    });
  });
});

describe('withReference', () => {
  it('appends the request id when there is one', () => {
    expect(withReference('Weavio had a problem.', 'a1b2c3d4e5f6')).toBe('Weavio had a problem. (Reference a1b2c3d4e5f6)');
    expect(withReference('Weavio had a problem.', null)).toBe('Weavio had a problem.');
  });
});
