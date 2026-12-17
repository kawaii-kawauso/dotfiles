'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setupFixture, startViewerServer, writeFakeClaude, readCalls } = require('./helpers');

let chromium = null;
try {
  ({ chromium } = require('playwright'));
} catch {}

async function withBoard(t, subProjects, fn) {
  if (!chromium) return t.skip('playwright が無い環境');
  let browser;
  try {
    browser = await chromium.launch();
  } catch (err) {
    return t.skip(`ブラウザを起動できない環境: ${err.message}`);
  }
  const fixture = setupFixture();
  for (const sub of subProjects) {
    const dir = path.join(fixture.projectDir, sub, 'docs', 'tasks');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'backlog.md'), '');
  }
  fs.writeFileSync(path.join(fixture.todoDir, fixture.todoFile), [
    '# 2026-01-01', '', '## demo-project', '',
    '### カードA', '- [ ] #1 タスク1', '- [ ] #2 タスク2', '- [x] #3 済みタスク', '',
    '### カードB', '- [x] #4 済み', '',
  ].join('\n'));
  const binDir = path.join(fixture.root, 'bin');
  const callLogPath = path.join(fixture.root, 'calls.log');
  writeFakeClaude(binDir, { callLogPath, delayMs: 20 });
  const server = await startViewerServer({
    VIEWER_TODO_DIR: fixture.todoDir, VIEWER_DATA_DIR: fixture.dataDir, PATH: `${binDir}${path.delimiter}${process.env.PATH}`,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('https://cdn.jsdelivr.net/**', (route) => route.abort());
    await page.goto(server.baseUrl.replace('127.0.0.1', 'localhost'));
    await page.locator('.group-card', { hasText: 'カードA' }).waitFor();
    await fn({ page, fixture, launches: () => readCalls(callLogPath).filter((l) => l.startsWith('--bg')) });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.stop();
  }
}

const bodyOf = (page, url) => page.waitForRequest((r) => r.url().endsWith(url) && r.method() === 'POST').then((r) => r.postDataJSON());

// AC-LP-1・AC-LP-4
test('列から起動すると、選んだサブプロジェクトで始まり、チャットのタブに出る', async (t) => {
  await withBoard(t, ['a', 'b'], async ({ page, fixture, launches }) => {
    await page.getByRole('button', { name: 'demo-project でセッションを起動' }).click();
    await page.locator('#launchDialog').waitFor({ state: 'visible' });
    assert.equal(await page.inputValue('#launchText'), '');
    await page.click('#launchSubmit');
    await page.getByText('依頼文を入力してください').waitFor();
    assert.deepEqual(launches(), []);

    await page.selectOption('#launchCwdSelect', { label: 'b' });
    await page.fill('#launchText', '構成を教えて');
    const sent = bodyOf(page, '/api/sessions/create');
    await page.press('#launchText', 'Control+Enter');
    const body = await sent;
    assert.equal(body.cwd, path.join(fixture.projectDir, 'b'));
    assert.equal(body.chat, true);
    await page.locator('#chatDialog').waitFor({ state: 'visible' });
    await page.locator('#chatSessionTabs [role="tab"][aria-selected="true"]').waitFor();
    assert.equal(await page.locator('#launchDialog').isVisible(), false);
    assert.equal(launches().length, 1);
  });
});

// AC-LP-1
test('起動先が1件ならサブプロジェクトの欄を出さず、0件ならダイアログを開かない', async (t) => {
  await withBoard(t, ['a'], async ({ page }) => {
    await page.getByRole('button', { name: 'demo-project でセッションを起動' }).click();
    await page.locator('#launchDialog').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#launchCwdField').isVisible(), false);
  });
  await withBoard(t, [], async ({ page }) => {
    await page.getByRole('button', { name: 'demo-project でセッションを起動' }).click();
    await page.getByText('backlog.md のあるプロジェクトが無いため起動できません').waitFor();
    assert.equal(await page.locator('#launchDialog').isVisible(), false);
  });
});

// AC-LP-2・AC-LP-4
test('ボード上のカードから新規セッションを起動し、カード詳細は開かない。完了カードにはボタンが無い', async (t) => {
  await withBoard(t, ['a'], async ({ page, launches }) => {
    assert.equal(await page.getByRole('button', { name: 'カードB のセッションを起動' }).count(), 0);
    await page.locator('.group-card', { hasText: 'カードA' }).hover();
    await page.getByRole('button', { name: 'カードA のセッションを起動' }).click();
    await page.locator('#launchDialog').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#cardDialog').isVisible(), false);
    assert.match(await page.inputValue('#launchText'), /^このカードの未完了タスクを進めてください。/);
    assert.deepEqual(launches(), []);
    const sent = bodyOf(page, '/api/session/launch');
    await page.click('#launchSubmit');
    const body = await sent;
    assert.equal(body.newSession, true);
    assert.equal(body.groupTitle, 'カードA');
    await page.getByText('セッションを起動しました').waitFor();
    assert.equal(await page.locator('#cardDialog').isVisible(), false);
    assert.equal(launches().length, 1);
  });
});

// AC-LP-3
test('タスク行から起動すると、そのタスクだけを引用した依頼になる。完了タスクにはボタンが無い', async (t) => {
  await withBoard(t, ['a'], async ({ page }) => {
    await page.locator('.group-card', { hasText: 'カードA' }).click();
    const rows = page.locator('#modalTasks .modal-task');
    assert.equal(await rows.filter({ hasText: '済みタスク' }).getByRole('button', { name: 'このタスクでセッションを起動' }).count(), 0);
    await rows.filter({ hasText: 'タスク2' }).getByRole('button', { name: 'このタスクでセッションを起動' }).click();
    const text = await page.inputValue('#launchText');
    assert.match(text, /^次のタスクだけを進めてください。/);
    assert.match(text, /> #2 タスク2$/);
    const sent = bodyOf(page, '/api/session/launch');
    await page.click('#launchSubmit');
    assert.equal((await sent).text, text);
    assert.equal(await rows.filter({ hasText: 'タスク2' }).locator('> input').isChecked(), false);
  });
});

test('新規カード追加の「新しいプロジェクト」欄は、書き込み先がある列では見えない', async (t) => {
  await withBoard(t, ['a'], async ({ page }) => {
    await page.getByRole('button', { name: 'demo-project にカードを追加' }).click();
    await page.locator('#newCardDialog').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#newCardProjectField').isVisible(), false);
  });
});
