// Builds the loadable extension into extension/dist (Chrome, Edge, Brave,
// Arc) or extension/dist-firefox.
//
//   npm run build       production: talks to the deployed Weavio
//   npm run build:dev   development: talks to http://localhost:3000
//   npm run package     production, without the pinned `key` (the Chrome Web
//                       Store assigns its own ID and refuses a manifest that
//                       has one), zipped to extension/weave-<version>.zip. The
//                       same zip goes to Microsoft Edge Add-ons.
//   --firefox           any of the above for Firefox (npm run build:firefox,
//                       npm run package:firefox): its own manifest (an event
//                       page instead of a service worker, a gecko id, the data
//                       it collects), `browser.*` for `chrome.*`, and no
//                       one-click connect (Firefox pages can't message an
//                       extension; the popup leads with pasting a token).
//                       Packaged as weave-firefox-<version>.zip plus
//                       weave-firefox-<version>-source.zip, which
//                       addons.mozilla.org requires for bundled code.
//
// WEAVE_API_BASE overrides either (e.g. a Vercel preview URL). The API origin
// is baked into the bundle and into host_permissions, so each build can reach
// exactly one Weavio and nothing else.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const dev = process.argv.includes('--dev');
const store = process.argv.includes('--store');
const firefox = process.argv.includes('--firefox');
if (dev && store) throw new Error('A store package is a production build; drop --dev.');
const PROD_BASE = 'https://weavio.app';
const apiBase = (process.env.WEAVE_API_BASE ?? (dev ? 'http://localhost:3000' : PROD_BASE)).replace(/\/+$/, '');
const origin = new URL(apiBase).origin;

const pkg = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));
// Public keys that pin each build's extension ID, so the Weavio site's
// one-click connect can allowlist them (src/lib/ext/extension-ids.ts).
const keys = JSON.parse(await readFile(new URL('./keys.json', import.meta.url), 'utf8'));
const pinned = dev ? keys.dev : keys.prod;
const out = new URL(firefox ? './dist-firefox/' : './dist/', import.meta.url);

/**
 * Firefox's id for Weavio. Permanent once the add-on is listed: addons.mozilla.org
 * ties the listing, its users and their updates to it, so never change it.
 */
const GECKO_ID = 'weave-extension@jey-breeze';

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
    target: firefox ? 'firefox140' : 'chrome116',
    define: {
      __WEAVE_API_BASE__: JSON.stringify(apiBase),
      __WEAVE_BROWSER__: JSON.stringify(firefox ? 'firefox' : 'chrome'),
      // Firefox's promise-based API under its own name; every call here
      // awaits, and its `chrome.*` alias is callback-first.
      ...(firefox ? { chrome: 'browser' } : {}),
    },
    minify: !dev,
    sourcemap: dev ? 'inline' : false,
    logLevel: 'warning',
  });
}

// chewy-latin.woff2 is the brand font for the popup's WEAVIO wordmark (SIL Open
// Font License), the same latin subset the site serves through next/font.
for (const file of ['popup.html', 'popup.css', 'chewy-latin.woff2']) {
  await copyFile(new URL(`./static/${file}`, import.meta.url), new URL(file, out));
}
// The Weavio mark (static/icons/icon.svg, rendered by scripts/icons.mjs).
const ICON_SIZES = [16, 32, 48, 128];
await mkdir(new URL('icons/', out), { recursive: true });
for (const size of ICON_SIZES) {
  await copyFile(new URL(`./static/icons/icon-${size}.png`, import.meta.url), new URL(`icons/icon-${size}.png`, out));
}
const icons = Object.fromEntries(ICON_SIZES.map((size) => [String(size), `icons/icon-${size}.png`]));
// Dev builds also get the preview harness and the store screenshot stage (see
// README). Never shipped. The harness fakes `chrome`, so Chrome builds only.
if (dev && !firefox) {
  for (const file of ['harness.html', 'screenshot.html']) {
    await copyFile(new URL(`./dev/${file}`, import.meta.url), new URL(file, out));
  }
}

// Permissions, smallest first:
// - storage for the token, and the one Weavio origin it talks to.
// - activeTab + scripting to read the page the user is on.
// - Chrome and Edge: the side panel, which stays open while the user moves
//   between tabs, so it reads the page in front of them as it changes. It may
//   do that on the job sites in src/sites.ts from install (Chrome's install
//   prompt names them), and on any other site only after the user grants
//   ANY_SITE from the panel (optional_host_permissions). Reading stays in the
//   browser; nothing is sent until the user presses Save, Tailor or Fill.
// - Firefox keeps the toolbar popup and activeTab for now: a page is read
//   when the user clicks the icon on it.
// externally_connectable lets only the Weavio origin's pages message the
// extension (one-click connect); `key` pins the extension ID for unpacked
// installs, and `npm run package` leaves it out because the store assigns its own.
// Node 24 strips the types, so the lists come straight from the source.
const { JOB_SITES, ANY_SITE } = await import(new URL('./src/sites.ts', import.meta.url).href);
const common = {
  manifest_version: 3,
  name: dev ? 'Weavio (dev)' : 'Weavio',
  version: pkg.version,
  description: pkg.description,
  homepage_url: origin,
  icons,
};
const manifest = firefox
  ? {
      ...common,
      action: { default_popup: 'popup.html', default_title: 'Weavio', default_icon: icons },
      // identity: one-click connect through Firefox's sign-in window
      // (src/connect-window.ts), since a page can't message a Firefox add-on.
      permissions: ['storage', 'activeTab', 'scripting', 'identity'],
      host_permissions: [`${origin}/*`],
      // Firefox has no extension service workers; an event page does the job.
      background: { scripts: ['background.js'] },
      browser_specific_settings: {
        gecko: {
          id: GECKO_ID,
          // 140 is the current ESR and the first to read
          // data_collection_permissions, which addons.mozilla.org requires.
          strict_min_version: '140.0',
          // What the extension handles, matching the Chrome Web Store's
          // privacy answers (store/LISTING.md): the job page a user saves
          // (websiteContent), the extension token (authenticationInfo), and
          // the user's own details it fills into application forms
          // (personallyIdentifyingInfo, and locationInfo for the address).
          data_collection_permissions: {
            required: ['websiteContent', 'authenticationInfo', 'personallyIdentifyingInfo', 'locationInfo'],
          },
        },
      },
    }
  : {
      ...common,
      // No default_popup: clicking the icon opens the side panel instead
      // (background.ts sets that behavior).
      action: { default_title: 'Weavio', default_icon: icons },
      side_panel: { default_path: 'popup.html' },
      permissions: ['storage', 'activeTab', 'scripting', 'sidePanel'],
      host_permissions: [`${origin}/*`, ...JOB_SITES],
      optional_host_permissions: [...ANY_SITE],
      // Unpacked builds pin their ID; the store package leaves it to the store.
      ...(store ? {} : { key: pinned.key }),
      // sidePanel.setPanelBehavior arrived in 116.
      minimum_chrome_version: '116',
      background: { service_worker: 'background.js' },
      externally_connectable: { matches: [`${origin}/*`] },
    };
await writeFile(new URL('manifest.json', out), JSON.stringify(manifest, null, 2) + '\n');

if (store) {
  // -X leaves out macOS extended attributes; the stores want a plain zip with
  // manifest.json at its root.
  const name = firefox ? `weave-firefox-${pkg.version}` : `weave-${pkg.version}`;
  const zip = new URL(`./${name}.zip`, import.meta.url).pathname;
  await rm(zip, { force: true });
  execFileSync('zip', ['-r', '-X', '-q', zip, '.'], { cwd: out.pathname });
  if (firefox) {
    // Bundled code needs its source for review: the extension, the shared
    // src/lib modules it imports, and what builds them, from the committed
    // tree, so nothing local or secret rides along.
    const source = new URL(`./${name}-source.zip`, import.meta.url).pathname;
    await rm(source, { force: true });
    execFileSync(
      'git',
      ['archive', '--format=zip', '-o', source, 'HEAD', '--', 'extension', 'src/lib', 'package.json', 'package-lock.json', 'tsconfig.json'],
      { cwd: new URL('..', import.meta.url).pathname },
    );
    console.log(`Packaged Weavio ${pkg.version} for Firefox → extension/${name}.zip (+ ${name}-source.zip), API ${apiBase}`);
  } else {
    console.log(`Packaged Weavio ${pkg.version} for the Chrome Web Store and Edge Add-ons → extension/${name}.zip, API ${apiBase}`);
  }
} else if (firefox) {
  console.log(`Built Weavio extension for Firefox (${dev ? 'dev' : 'prod'}) → extension/dist-firefox, API ${apiBase}, ID ${GECKO_ID}`);
} else {
  console.log(
    `Built Weavio extension (${dev ? 'dev' : 'prod'}) → extension/dist, API ${apiBase}, ID ${pinned.id}`,
  );
}
