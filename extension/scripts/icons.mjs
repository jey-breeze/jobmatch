// Renders static/icons/icon.svg (the Weave mark, as on the site) to the PNG
// sizes Chrome and the Web Store use. Run on a Mac with Chrome installed:
//   node scripts/icons.mjs
// Headless Chrome draws each size at 1x, centered on a transparent 400px page;
// sips crops the center (it crops from the center, whatever the offset says).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SIZES = [16, 32, 48, 128];
const here = new URL('../static/icons/', import.meta.url);
const svg = readFileSync(new URL('icon.svg', here), 'utf8');
const work = mkdtempSync(join(tmpdir(), 'weave-icons-'));

for (const size of SIZES) {
  // The Web Store wants the 128px icon as 96px of artwork with 16px of
  // transparent padding; the toolbar sizes use the full square.
  const art = size === 128 ? 96 : size;
  const page = join(work, `icon-${size}.html`);
  writeFileSync(
    page,
    `<!doctype html><html><body style="margin:0;background:transparent;width:400px;height:400px;display:grid;place-items:center">` +
      svg.replace('<svg ', `<svg width="${art}" height="${art}" style="display:block" `) +
      `</body></html>`,
  );
  const shot = join(work, `shot-${size}.png`);
  execFileSync(CHROME, [
    '--headless',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--default-background-color=00000000',
    '--window-size=400,400',
    `--screenshot=${shot}`,
    `file://${page}`,
  ], { stdio: 'ignore' });
  const out = new URL(`icon-${size}.png`, here).pathname;
  execFileSync('sips', ['-c', String(size), String(size), shot, '--out', out], { stdio: 'ignore' });
  console.log(`icon-${size}.png`);
}
