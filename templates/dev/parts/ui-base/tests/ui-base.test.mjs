// 部品の見本（src/ui-catalog.html）で、部品の動きと読みやすさを確かめる。test-base の部品が要る。
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { launchChromium } from './screen/browser.mjs';
import { findLayoutProblems } from './screen/find-layout-problems.mjs';

const source = new URL('../src/', import.meta.url);
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
let server;
let browser;

before(async () => {
  server = createServer((request, response) => {
    const name = request.url.slice(1);
    if (!['ui-catalog.html', 'ui.css', 'ui.js'].includes(name)) return response.writeHead(404).end();
    return response.writeHead(200, { 'content-type': TYPES[name.split('.').at(-1)] }).end(readFileSync(new URL(name, source)));
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  browser = await launchChromium();
});
after(async () => {
  await browser?.close();
  server?.close();
});

async function openCatalog(t, options = {}) {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce', ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/ui-catalog.html`);
  return page;
}

const STATES = {
  'そのまま': async () => {},
  'シート': (page) => page.click('#open-sheet'),
  '確かめ': (page) => page.click('#open-card'),
  '知らせ': (page) => page.click('#remove'),
};
for (const colorScheme of ['light', 'dark']) {
  for (const [name, open] of Object.entries(STATES)) {
    test(`${name}（${colorScheme}）は、はみ出さず、読めて、読み上げでも使える`, async (t) => {
      const page = await openCatalog(t, { colorScheme });
      await open(page);
      await page.evaluate(axeSource);
      const violations = await page.evaluate(async () => (await globalThis.axe.run()).violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target}`)));
      const layout = await page.evaluate(findLayoutProblems);
      // 知らせは上に少しの間だけ重なり、消えれば下の物を押せる
      assert.deepEqual([...violations, ...layout.filter((problem) => name !== '知らせ' || !problem.includes('隠れて'))], []);
    });
  }
}

test('押せる物は、どれも指で押せる大きさ（44px 以上）', async (t) => {
  const page = await openCatalog(t);
  const small = await page.$$eval('button, input', (elements) => elements.filter((element) => element.checkVisibility()).map((element) => element.getBoundingClientRect())
    .filter((box) => box.width < 44 || box.height < 44).length);
  assert.equal(small, 0);
});

test('窓は、暗い所・Esc・戻るボタンのどれでも閉じ、焦点が元のボタンに戻る', async (t) => {
  const page = await openCatalog(t);
  const closers = {
    '暗い所': () => page.mouse.click(160, 10),
    Esc: () => page.keyboard.press('Escape'),
    '戻るボタン': () => page.evaluate(async () => (await import('/ui.js')).closeTopDialog()),
  };
  for (const [name, close] of Object.entries(closers)) {
    await page.click('#open-sheet');
    await close();
    assert.equal(await page.locator('dialog[open]').count(), 0, name);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'open-sheet', name);
  }
});

test('窓の中を押しても閉じない', async (t) => {
  const page = await openCatalog(t);
  await page.click('#open-sheet');
  await page.click('#sheet-title');
  assert.equal(await page.locator('#sheet[open]').count(), 1);
});

test('閉じる窓が無ければ、戻るボタンはアプリに任せる', async (t) => {
  const page = await openCatalog(t);
  assert.equal(await page.evaluate(async () => (await import('/ui.js')).closeTopDialog()), false);
});

test('消す確かめでは、最初の焦点が消さない方に当たる', async (t) => {
  const page = await openCatalog(t);
  await page.click('#open-card');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'やめる');
});

test('長いシートでも、ボタンは画面の中に残る', async (t) => {
  const page = await openCatalog(t);
  await page.click('#open-sheet');
  const box = await page.locator('#sheet [data-close]').boundingBox();
  assert.ok(box.y + box.height <= 568);
});

test('知らせは時間で消え、「元に戻す」がある物は長く残る', async (t) => {
  const page = await openCatalog(t);
  await page.clock.install();
  await page.click('#remove');
  await page.clock.runFor(9_000);
  await page.click('.notice button');
  assert.equal(await page.textContent('.notice span'), '元に戻しました');
  await page.clock.runFor(4_100);
  assert.equal(await page.locator('.notice').isVisible(), false);
});

test('窓を開いている間の知らせも、窓の手前に出て押せる。窓を閉じた後も次の知らせが出る', async (t) => {
  const page = await openCatalog(t);
  await page.click('#open-card');
  await page.evaluate(async () => (await import('/ui.js')).showNotice('保存できませんでした', { action: { label: 'もう一度', run: () => { globalThis.isRetried = true; } } }));
  await page.click('.notice button', { timeout: 3000 });
  assert.equal(await page.evaluate(() => globalThis.isRetried), true);
  await page.keyboard.press('Escape');
  await page.click('#remove');
  assert.equal(await page.locator('.notice').isVisible(), true);
});

test('長いシートの中身は、キーボードでも上下に動かせる', async (t) => {
  const page = await openCatalog(t);
  await page.click('#open-sheet');
  await page.focus('#sheet .dialog-body');
  await page.keyboard.press('End');
  await page.waitForFunction(() => document.querySelector('#sheet .dialog-body').scrollTop > 0, null, { timeout: 3000 });
});

test('動きを減らす設定では、窓が動かずに出る', async (t) => {
  const page = await openCatalog(t);
  await page.click('#open-sheet');
  assert.equal(await page.$eval('#sheet', (sheet) => getComputedStyle(sheet).animationDuration), '0s');
});
