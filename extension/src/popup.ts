import { fetchMe, type MeResult } from './api';
import { API_BASE, SETTINGS_URL, connectUrl } from './config';
import { clearToken, getToken, setToken } from './storage';

/**
 * The toolbar popup: connect this browser to a Weave account, show who it's
 * connected as, and disconnect. The main path is one-click connect (open the
 * Weave connect page, which hands the extension a token); pasting a token by
 * hand is the fallback. Rendered with plain DOM calls and textContent (never
 * innerHTML), so nothing from the API is parsed as HTML.
 */

type Notice = { tone: 'error' | 'info'; text: string };

type View =
  | { kind: 'checking' }
  | { kind: 'disconnected'; notice?: Notice; draft?: string; paste?: boolean }
  | { kind: 'connecting'; draft: string }
  | { kind: 'connected'; email: string | null; name: string | null }
  | { kind: 'unreachable'; notice: Notice };

const app = document.getElementById('app') as HTMLElement;

type Child = Node | string | null | undefined | false;

function h(tag: string, props: Record<string, string> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') el.className = value;
    else el.setAttribute(key, value);
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

function button(label: string, onClick: () => void, variant: 'primary' | 'secondary' | 'link' = 'primary', disabled = false) {
  const el = h('button', { type: 'button', class: `btn btn-${variant}` }, label) as HTMLButtonElement;
  el.disabled = disabled;
  el.addEventListener('click', onClick);
  return el;
}

function notice(n: Notice | undefined) {
  return n ? h('p', { class: `notice notice-${n.tone}`, role: n.tone === 'error' ? 'alert' : 'status' }, n.text) : null;
}

function openSettings() {
  void chrome.tabs.create({ url: SETTINGS_URL });
}

/** Open the Weave connect page; it finishes the connection in that tab. */
function openConnect() {
  void chrome.tabs.create({ url: connectUrl(chrome.runtime.id) });
  window.close();
}

/** What to tell the user for each failed connect, in their terms. */
function failureNotice(result: Exclude<MeResult, { kind: 'ok' }>): Notice {
  switch (result.kind) {
    case 'malformed':
      return { tone: 'error', text: 'That doesn’t look like a Weave token. Tokens start with wv_ext_.' };
    case 'auth':
      return {
        tone: 'error',
        text: 'That token didn’t work. It may have been revoked. Create a new one in Weave settings.',
      };
    case 'network':
      return { tone: 'error', text: 'Couldn’t reach Weave. Check your connection and try again.' };
    case 'server':
      return { tone: 'error', text: 'Weave had a problem. Try again in a minute.' };
  }
}

function header() {
  const host = new URL(API_BASE).host;
  return h(
    'header',
    { class: 'header' },
    h('span', { class: 'mark', 'aria-hidden': 'true' }),
    h('span', { class: 'wordmark' }, 'weave'),
    API_BASE.startsWith('http://localhost') ? h('span', { class: 'env' }, host) : null,
  );
}

function render(view: View) {
  app.replaceChildren(header(), body(view));
}

function body(view: View): HTMLElement {
  switch (view.kind) {
    case 'checking':
      return h('section', { class: 'body' }, h('p', { class: 'muted' }, 'Checking your connection…'));

    case 'connected': {
      const who = view.email ?? view.name ?? 'your Weave account';
      return h(
        'section',
        { class: 'body' },
        h('p', { class: 'status' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Connected'),
        h('p', { class: 'who' }, 'Signed in as ', h('b', {}, who)),
        h('p', { class: 'muted small' }, 'Saving jobs from job pages arrives in the next update.'),
        h('div', { class: 'row' }, button('Disconnect', () => void disconnect(), 'secondary')),
      );
    }

    case 'unreachable':
      return h(
        'section',
        { class: 'body' },
        notice(view.notice),
        h(
          'div',
          { class: 'row' },
          button('Try again', () => void boot()),
          button('Disconnect', () => void disconnect(), 'secondary'),
        ),
      );

    case 'disconnected':
      if (!view.paste) {
        return h(
          'section',
          { class: 'body' },
          h('h1', { class: 'title' }, 'Connect this browser'),
          h(
            'p',
            { class: 'muted small' },
            'Save jobs to Weave from any job site. Connecting opens Weave in a new tab — if you’re signed in, it takes one click.',
          ),
          notice(view.notice),
          h(
            'div',
            { class: 'stack' },
            button('Connect with Weave', openConnect),
            button('Paste a token instead', () => render({ kind: 'disconnected', paste: true }), 'link'),
          ),
        );
      }
    // falls through: the paste form
    case 'connecting': {
      const busy = view.kind === 'connecting';
      const input = h('input', {
        id: 'token',
        type: 'password',
        autocomplete: 'off',
        spellcheck: 'false',
        placeholder: 'wv_ext_…',
        'aria-describedby': 'token-help',
      }) as HTMLInputElement;
      input.value = view.draft ?? '';
      input.disabled = busy;
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') void connect(input.value);
      });
      queueMicrotask(() => input.focus());

      return h(
        'section',
        { class: 'body' },
        h('h1', { class: 'title' }, 'Paste a token'),
        h(
          'p',
          { class: 'muted small', id: 'token-help' },
          'Create one in Weave under Settings → Extension. Each browser gets its own, and you can revoke it any time.',
        ),
        h('label', { class: 'label', for: 'token' }, 'Extension token'),
        input,
        view.kind === 'disconnected' ? notice(view.notice) : null,
        h(
          'div',
          { class: 'row' },
          button(busy ? 'Connecting…' : 'Connect', () => void connect(input.value), 'primary', busy),
          button('Get a token', openSettings, 'link'),
        ),
        busy ? null : button('← Back to one-click connect', () => render({ kind: 'disconnected' }), 'link'),
      );
    }
  }
}

async function connect(raw: string) {
  const token = raw.trim();
  if (!token) {
    render({ kind: 'disconnected', paste: true, notice: { tone: 'error', text: 'Paste your token first.' } });
    return;
  }
  render({ kind: 'connecting', draft: token });
  const result = await fetchMe(API_BASE, token);
  if (result.kind === 'ok') {
    await setToken(token);
    render({ kind: 'connected', email: result.email, name: result.name });
  } else {
    render({ kind: 'disconnected', paste: true, notice: failureNotice(result), draft: token });
  }
}

async function disconnect() {
  await clearToken();
  render({
    kind: 'disconnected',
    notice: {
      tone: 'info',
      text: 'Disconnected this browser. To stop the token working anywhere, revoke it in Weave settings.',
    },
  });
}

/** On open: verify a stored token, so a revoked one is caught immediately. */
async function boot() {
  const token = await getToken();
  if (!token) {
    render({ kind: 'disconnected' });
    return;
  }
  render({ kind: 'checking' });
  const result = await fetchMe(API_BASE, token);
  if (result.kind === 'ok') {
    render({ kind: 'connected', email: result.email, name: result.name });
  } else if (result.kind === 'auth' || result.kind === 'malformed') {
    // The token is dead; forget it so the next open starts clean.
    await clearToken();
    render({
      kind: 'disconnected',
      notice: {
        tone: 'error',
        text: 'This browser was disconnected — its token was revoked or is no longer valid. Create a new one to reconnect.',
      },
    });
  } else {
    // Offline or a server blip: keep the token and let the user retry.
    render({ kind: 'unreachable', notice: failureNotice(result) });
  }
}

void boot();
