/**
 * The extension token, kept in `chrome.storage.local`. Local, not sync: each
 * browser gets its own token (and its own row in Settings → Extension), so
 * revoking one browser never disconnects another.
 */

export const TOKEN_KEY = 'weaveToken';
const KEY = TOKEN_KEY;

export async function getToken(): Promise<string | null> {
  const stored = await chrome.storage.local.get(KEY);
  const value = stored[KEY];
  return typeof value === 'string' ? value : null;
}

export async function setToken(token: string): Promise<void> {
  await chrome.storage.local.set({ [KEY]: token });
}

export async function clearToken(): Promise<void> {
  await chrome.storage.local.remove(KEY);
}
