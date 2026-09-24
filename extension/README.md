# Weave browser extension

Saves jobs to Weave from job sites. The plan is in
[`docs/EXTENSION-BUILD-PLAN.md`](../docs/EXTENSION-BUILD-PLAN.md). This folder
is its own package and is never built or imported by the Next.js app.

## Build

```bash
cd extension
npm install
npm run build        # talks to the deployed Weave
npm run build:dev    # talks to http://localhost:3000 (run `npm run dev` at the repo root)
```

Set `WEAVE_API_BASE` to point a build at anything else, such as a Vercel
preview URL. The build writes a ready-to-load extension to `extension/dist/`.

## Load it in Chrome

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose `extension/dist`.
3. Pin **Weave** from the puzzle-piece menu so it shows in the toolbar.

After rebuilding, click the reload arrow on the Weave card in
`chrome://extensions`.

## Connect it to your account

1. In Weave, go to **Settings → Extension**, name the browser, and click
   **Create extension token**. Copy the token (it's shown once).
2. Click the Weave toolbar icon, paste the token, and click **Connect**.

The popup should say **Connected** and show your email. Revoking the token in
Settings disconnects the browser the next time the popup opens.

## How it talks to Weave

- The token lives in `chrome.storage.local`, so each browser has its own token
  and its own row in Settings.
- API calls come from the popup (and later a background script), never from
  scripts injected into job pages: extension pages can reach the Weave origin
  listed in `host_permissions` without CORS, while injected scripts cannot.
- Requests send the bearer token and omit cookies, so the extension only ever
  acts as the token's user.

## Preview the popup without Chrome

```bash
npm run build:dev
node serve.mjs       # http://127.0.0.1:5178
```

Open `http://127.0.0.1:5178/harness.html?s=empty` (or `connected`, `revoked`,
`offline`). The harness fakes `chrome.storage` and the API so each popup state
can be checked in an ordinary tab. It is only copied into dev builds.

## Checks

```bash
npm run typecheck    # in extension/
npm test             # at the repo root; runs extension/src tests too
```
