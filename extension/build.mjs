// Builds the loadable extension into extension/dist.
//
//   npm run build       production: talks to the deployed Weave
//   npm run build:dev   development: talks to http://localhost:3000
//   npm run package     production, without the pinned `key` (the Chrome Web
//                       Store assigns its own ID and refuses a manifest that
//                       has one), zipped to extension/weave-<version>.zip
//
// WEAVE_API_BASE overrides either (e.g. a Vercel preview URL). The API origin
// is baked into the bundle and into host_permissions, so each build can reach
// exactly one Weave and nothing else.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const dev = process.argv.includes('--dev');
const store = process.argv.includes('--store');
if (dev && store) throw new Error('A store package is a production build; drop --dev.');
const PROD_BASE = 'https://jobmatch-phi-azure.vercel.app';
const apiBase = (process.env.WEAVE_API_BASE ?? (dev ? 'http://localhost:3000' : PROD_BASE)).replace(/\/+$/, '');
const origin = new URL(apiBase).origin;

const pkg = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));
// Public keys that pin each build's extension ID, so the Weave site's
// one-click connect can allowlist them (src/lib/ext/extension-ids.ts).
const keys = JSON.parse(await readFile(new URL('./keys.json', import.meta.url), 'utf8'));
const pinned = dev ? keys.dev : keys.prod;
const out = new URL('./dist/', import.meta.url);

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

// popup and background, plus the autofill script injected into application
// pages on click (src/autofill/index.ts).
const entries = { popup: 'popup.ts', background: 'background.ts', autofill: 'autofill/index.ts' };
for (const [entry, source] of Object.entries(entries)) {
  await build({
    entryPoints: [new URL(`./src/${source}`, import.meta.url).pathname],
    bundle: true,
    outfile: new URL(`./${entry}.js`, out).pathname,
    format: 'iife',
    target: 'chrome114',
    define: { __WEAVE_API_BASE__: JSON.stringify(apiBase) },
    minify: !dev,
    sourcemap: dev ? 'inline' : false,
    logLevel: 'warning',
  });
}

for (const file of ['popup.html', 'popup.css']) {
  await copyFile(new URL(`./static/${file}`, import.meta.url), new URL(file, out));
}
// The Weave mark (static/icons/icon.svg, rendered by scripts/icons.mjs).
const ICON_SIZES = [16, 32, 48, 128];
await mkdir(new URL('icons/', out), { recursive: true });
for (const size of ICON_SIZES) {
  await copyFile(new URL(`./static/icons/icon-${size}.png`, import.meta.url), new URL(`icons/icon-${size}.png`, out));
}
const icons = Object.fromEntries(ICON_SIZES.map((size) => [String(size), `icons/icon-${size}.png`]));
// Dev builds also get the preview harness and the store screenshot stage (see
// README). Never shipped.
if (dev) {
  for (const file of ['harness.html', 'screenshot.html']) {
    await copyFile(new URL(`./dev/${file}`, import.meta.url), new URL(file, out));
  }
}

// Least privilege: storage for the token and the one Weave origin, plus
// activeTab + scripting to read the page the user is on — activeTab grants
// access to that tab only when they click the toolbar icon, so the extension
// never sees pages the user didn't point it at.
// externally_connectable lets only that origin's pages message the extension
// (one-click connect); `key` pins the extension ID for unpacked installs, and
// `npm run package` leaves it out because the store assigns its own.
const manifest = {
  manifest_version: 3,
  name: dev ? 'Weave (dev)' : 'Weave',
  version: pkg.version,
  description: pkg.description,
  // Unpacked builds pin their ID; the store package leaves it to the store.
  ...(store ? {} : { key: pinned.key }),
  // chrome.storage.session (the tailored file, saved pages) arrived in 102.
  minimum_chrome_version: '102',
  homepage_url: origin,
  icons,
  action: { default_popup: 'popup.html', default_title: 'Weave', default_icon: icons },
  background: { service_worker: 'background.js' },
  permissions: ['storage', 'activeTab', 'scripting'],
  host_permissions: [`${origin}/*`],
  externally_connectable: { matches: [`${origin}/*`] },
};
await writeFile(new URL('manifest.json', out), JSON.stringify(manifest, null, 2) + '\n');

if (store) {
  // -X leaves out macOS extended attributes; the store wants a plain zip with
  // manifest.json at its root.
  const zip = new URL(`./weave-${pkg.version}.zip`, import.meta.url).pathname;
  await rm(zip, { force: true });
  execFileSync('zip', ['-r', '-X', '-q', zip, '.'], { cwd: out.pathname });
  console.log(`Packaged Weave ${pkg.version} for the Chrome Web Store → extension/weave-${pkg.version}.zip, API ${apiBase}`);
} else {
  console.log(
    `Built Weave extension (${dev ? 'dev' : 'prod'}) → extension/dist, API ${apiBase}, ID ${pinned.id}`,
  );
}
