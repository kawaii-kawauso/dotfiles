import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChromium } from './browser.mjs';
import { findLayoutProblems } from './find-layout-problems.mjs';
import { LANGUAGES, NOW, SCREENS, SITE_DIRECTORY, SIZES } from './screens.mjs';

const site = fileURLToPath(new URL(`../../${SITE_DIRECTORY}/`, import.meta.url));
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

let server;
let browser;

before(async () => {
  server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
    let file = join(site, path);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    return createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  browser = await launchChromium();
});

after(async () => {
  await browser?.close();
  server?.close();
});

for (const screen of SCREENS) {
  for (const language of LANGUAGES) {
    for (const size of SIZES) {
      test(`${screen.name}（${language}、${size.width}×${size.height}）は、はみ出さず、読めて、押せる`, async () => {
        const context = await browser.newContext({ viewport: size, locale: language, timezoneId: 'Asia/Tokyo', reducedMotion: 'reduce' });
        context.setDefaultTimeout(10_000);
        try {
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.clock.install({ time: NOW });
          await page.goto(`http://127.0.0.1:${server.address().port}/`);
          await screen.open(page);
          await page.evaluate(() => document.fonts.ready.then(() => {}));
          await page.evaluate(axeSource);
          const lowContrast = await page.evaluate(async () => {
            const { violations } = await globalThis.axe.run(document, { runOnly: ['color-contrast'] });
            return violations.flatMap((violation) => violation.nodes.map((node) => `文字の色が薄い: ${node.target.join(' ')}（${node.any[0]?.data?.contrastRatio}、必要 ${node.any[0]?.data?.expectedContrastRatio}）`));
          });
          assert.deepEqual([...errors, ...(await page.evaluate(findLayoutProblems)), ...lowContrast], []);
        } finally {
          await context.close();
        }
      });
    }
  }
}
