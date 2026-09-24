// Renders the Chrome Web Store images into extension/store/ from
// dev/screenshot.html, which stages the real popup (the dev harness) beside a
// mock job site. Run on a Mac with Chrome installed:
//   node scripts/screenshots.mjs
// It makes a dev build, serves it on a spare port (the stage uses iframes, so
// it needs http, not file://), and lets headless Chrome play each scene.
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5179;
const root = fileURLToPath(new URL('../', import.meta.url));
const out = (name) => fileURLToPath(new URL(`../store/${name}`, import.meta.url));

const SHOTS = [
  { scene: 'save', file: 'screenshot-1-save.png', size: '1280,800' },
  { scene: 'tailor', file: 'screenshot-2-tailor.png', size: '1280,800' },
  { scene: 'fill', file: 'screenshot-3-fill.png', size: '1280,800' },
  { scene: 'tile', file: 'promo-tile-440x280.png', size: '440,280' },
];

execFileSync('node', ['build.mjs', '--dev'], { cwd: root, stdio: 'inherit' });
const server = spawn('node', ['serve.mjs'], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 800));

try {
  for (const { scene, file, size } of SHOTS) {
    execFileSync(
      CHROME,
      [
        '--headless',
        '--disable-gpu',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        // Light mode whatever the Mac is set to, to match the light mock site.
        '--blink-settings=preferredColorScheme=1',
        `--window-size=${size}`,
        // Scenes click through the popup with timers; let them all run.
        '--virtual-time-budget=15000',
        `--screenshot=${out(file)}`,
        `http://127.0.0.1:${PORT}/screenshot.html?scene=${scene}`,
      ],
      { stdio: 'ignore' },
    );
    console.log(`store/${file}`);
  }
} finally {
  server.kill();
}
