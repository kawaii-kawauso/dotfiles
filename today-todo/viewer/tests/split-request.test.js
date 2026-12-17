'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setupFixture, startViewerServer } = require('./helpers');

const REQUEST = '検索欄を付けて\nあとCSVの文字化けも直して';
const TWO_TASKS = { tasks: [
  { title: '検索欄を追加する', steps: ['画面を特定する', '検索欄を実装する'] },
  { title: 'CSVの文字化けを直す', steps: [] },
] };

function post(server, url, body) {
  return fetch(`${server.baseUrl}${url}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

// `claude -p --output-format json` の応答だけをまねる。標準入力が閉じるまで待つのは、閉じ忘れを時間切れとして検出するため。
function writeFakeSplitClaude(binDir, { output, exitCode = 0, hang = false }) {
  fs.mkdirSync(binDir, { recursive: true });
  const argsPath = path.join(binDir, 'args.json');
  fs.writeFileSync(path.join(binDir, 'claude'), `#!/usr/bin/env node
require('fs').writeFileSync(${JSON.stringify(argsPath)}, JSON.stringify(process.argv.slice(2)));
process.stdin.resume();
process.stdin.on('end', () => {
  if (${hang}) return setTimeout(() => {}, 60000);
  process.stdout.write(${JSON.stringify(typeof output === 'string' ? output : JSON.stringify({ type: 'result', structured_output: output }))});
  process.exitCode = ${exitCode};
});
`, { mode: 0o755 });
  return argsPath;
}

function setup(backlogMd, fake) {
  const fixture = setupFixture();
  const backlog = path.join(fixture.projectDir, 'docs', 'tasks', 'backlog.md');
  fs.mkdirSync(path.dirname(backlog), { recursive: true });
  fs.writeFileSync(backlog, backlogMd);
  const binDir = path.join(fixture.root, 'bin');
  const argsPath = writeFakeSplitClaude(binDir, fake);
  const env = {
    VIEWER_TODO_DIR: fixture.todoDir, VIEWER_DATA_DIR: fixture.dataDir,
    VIEWER_SPLIT_REQUEST: '1', PATH: `${binDir}${path.delimiter}${process.env.PATH}`,
  };
  const card = { file: fixture.todoFile, columnName: 'demo-project', text: REQUEST };
  const read = () => fs.readFileSync(backlog, 'utf-8');
  return { fixture, backlog, argsPath, env, card, read };
}

async function withServer(env, fn) {
  const server = await startViewerServer(env);
  try {
    return await fn(server);
  } finally {
    await server.stop();
  }
}

const getBoard = async (server, ctx) => (await fetch(`${server.baseUrl}/api/board?file=${ctx.fixture.todoFile}`)).json();
const memoPathsOf = (ctx) => [...ctx.read().matchAll(/\]\((inbox\/[^)]+)\)/g)].map((m) => path.join(path.dirname(ctx.backlog), m[1]));

// AC-SP-SRV-1
test('依頼文を成果物ごとの見出し・行・memo.mdに分け、完了節の前に連番で書く', async () => {
  const ctx = setup('## 進行中\n\n### 既存\n- [ ] #4 既存\n\n## 完了\n- [x] #5 済み\n', { output: TWO_TASKS });
  await withServer(ctx.env, async (server) => {
    const res = await post(server, '/api/cards', ctx.card);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      cards: [{ number: 6, text: '検索欄を追加する' }, { number: 7, text: 'CSVの文字化けを直す' }],
      split: true, mirroredToAggregate: true,
    });
    const groups = (await getBoard(server, ctx)).columns[0].groups;
    for (const title of ['検索欄を追加する', 'CSVの文字化けを直す']) {
      assert.equal(groups.filter((g) => g.title === `demo-project ▸ ${title}`).length, 1, title);
    }
  });
  assert.match(ctx.read(), new RegExp([
    '^## 進行中\\n\\n### 既存\\n- \\[ \\] #4 既存\\n',
    '### 検索欄を追加する\\n- \\[ \\] #6 検索欄を追加する → \\[memo\\.md\\]\\(inbox/[^)]+/memo\\.md\\)\\n',
    '### CSVの文字化けを直す\\n- \\[ \\] #7 CSVの文字化けを直す → \\[memo\\.md\\]\\(inbox/[^)]+/memo\\.md\\)\\n',
    '## 完了\\n- \\[x\\] #5 済み\\n$',
  ].join('\\n')));
  const [first, second] = memoPathsOf(ctx).map((p) => fs.readFileSync(p, 'utf-8'));
  assert.equal(first, `# 検索欄を追加する\n\n## 手順\n\n- [ ] 画面を特定する\n- [ ] 検索欄を実装する\n\n## 依頼文\n\n${REQUEST}\n`);
  assert.equal(second, `# CSVの文字化けを直す\n\n## 依頼文\n\n${REQUEST}\n`);
  const args = JSON.parse(fs.readFileSync(ctx.argsPath, 'utf-8'));
  assert.equal(args[args.length - 1], REQUEST);
  assert.equal(args[args.indexOf('--tools') + 1], '');
});

// AC-SP-SRV-1（3）・AC-CS-SRV-1
test('同名や状態見出しに似た題名でも、列を再同期して1成果物1カードのまま残る', async () => {
  const ctx = setup('### 検索欄を追加する\n- [ ] #1 先にあった行\n', { output: { tasks: [
    { title: '検索欄を追加する', steps: [] }, { title: '完了ボタンを置く', steps: [] },
  ] } });
  await withServer(ctx.env, async (server) => {
    assert.equal((await post(server, '/api/cards', ctx.card)).status, 200);
    assert.equal((await post(server, '/api/board/sync-column', { file: ctx.fixture.todoFile, column: 'demo-project' })).status, 200);
    const groups = (await getBoard(server, ctx)).columns[0].groups;
    for (const heading of ['検索欄を追加する', '検索欄を追加する（2）', '「完了ボタンを置く」']) {
      const found = groups.filter((g) => g.title === `demo-project ▸ ${heading}`);
      assert.equal(found.length, 1, heading);
      assert.equal(found[0].tasks.length, 1, heading);
    }
  });
});

// AC-SP-SRV-2
for (const [name, fake] of [
  ['CLIのエラー', { output: 'not logged in', exitCode: 1 }],
  ['JSONでない応答', { output: 'こんにちは' }],
  ['成果物が0件', { output: { tasks: [] } }],
  ['題名が空', { output: { tasks: [{ title: ' ', steps: [] }] } }],
  ['時間切れ', { output: TWO_TASKS, hang: true }],
]) {
  test(`分割に失敗したら1行で起票する: ${name}`, async () => {
    const ctx = setup('- [ ] #1 既存\n', fake);
    await withServer({ ...ctx.env, ...(fake.hang ? { VIEWER_SPLIT_TIMEOUT_MS: '500' } : {}) }, async (server) => {
      const res = await post(server, '/api/cards', ctx.card);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.split, false);
      assert.deepEqual(data.cards, [{ number: 2, text: '検索欄を付けて あとCSVの文字化けも直して' }]);
    });
    assert.equal(ctx.read(), '- [ ] #1 既存\n- [ ] #2 検索欄を付けて あとCSVの文字化けも直して\n');
    assert.ok(!fs.existsSync(path.join(path.dirname(ctx.backlog), 'inbox')));
  });
}

// AC-SP-SRV-1・AC-CB-SRV-5
test('createProjectでも分割し、#1から採番して完了節の前に書く', async () => {
  const ctx = setup('', { output: TWO_TASKS });
  const template = path.join(ctx.fixture.root, '_templates', 'dev', 'docs', 'tasks', 'backlog.md');
  fs.mkdirSync(path.dirname(template), { recursive: true });
  fs.writeFileSync(template, '# Todo\n\n## 進行中\n\n## 完了\n');
  await withServer(ctx.env, async (server) => {
    const res = await post(server, '/api/cards', { ...ctx.card, columnName: 'new-col', createProject: {} });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).cards.map((c) => c.number), [1, 2]);
  });
  const md = fs.readFileSync(path.join(ctx.fixture.root, 'new-col', 'docs', 'tasks', 'backlog.md'), 'utf-8');
  assert.ok(md.indexOf('#2 CSV') > 0 && md.indexOf('#2 CSV') < md.indexOf('## 完了'));
});

// AC-SP-SRV-3・AC-SP-SRV-4
test('手順をボードに付け、チェックをmemo.mdへ書く。文が食い違えば409で何も書かない', async () => {
  const ctx = setup('- [ ] #1 既存\n', { output: TWO_TASKS });
  await withServer(ctx.env, async (server) => {
    await post(server, '/api/cards', ctx.card);
    const tasks = (await getBoard(server, ctx)).columns[0].groups.flatMap((g) => g.tasks);
    const task = tasks.find((t) => t.number === 2);
    assert.deepEqual(task.steps, [{ text: '画面を特定する', done: false }, { text: '検索欄を実装する', done: false }]);
    assert.equal(tasks.find((t) => t.number === 3).steps, undefined);

    const step = { file: ctx.fixture.todoFile, taskId: task.id, index: 1, text: '検索欄を実装する', done: true };
    const ok = await post(server, '/api/steps', step);
    assert.equal(ok.status, 200);
    assert.deepEqual((await ok.json()).steps.map((s) => s.done), [false, true]);
    const [memoPath] = memoPathsOf(ctx);
    const saved = fs.readFileSync(memoPath, 'utf-8');
    assert.match(saved, /- \[ \] 画面を特定する\n- \[x\] 検索欄を実装する\n/);

    assert.equal((await post(server, '/api/steps', { ...step, index: 0 })).status, 409);
    assert.equal((await post(server, '/api/steps', { ...step, index: '1' })).status, 400);
    assert.equal((await post(server, '/api/steps', { ...step, taskId: 'none' })).status, 404);
    assert.equal(fs.readFileSync(memoPath, 'utf-8'), saved);
  });
});

let chromium = null;
try {
  ({ chromium } = require('playwright'));
} catch {}

// AC-SP-UI-1・AC-SP-UI-2
test('画面から追加すると分割中の表示と件数の通知が出て、カード詳細の手順をチェックできる', async (t) => {
  if (!chromium) return t.skip('playwright が無い環境');
  let browser;
  try {
    browser = await chromium.launch();
  } catch (err) {
    return t.skip(`ブラウザを起動できない環境: ${err.message}`);
  }
  const ctx = setup('- [ ] #1 既存\n', { output: TWO_TASKS });
  try {
    await withServer(ctx.env, async (server) => {
      const page = await browser.newPage();
      await page.route('https://cdn.jsdelivr.net/**', (route) => route.abort());
      await page.route('**/api/cards', async (route) => {
        await new Promise((r) => setTimeout(r, 500));
        await route.continue();
      });
      await page.goto(server.baseUrl.replace('127.0.0.1', 'localhost'));
      await page.locator('.group-card').first().waitFor();
      await page.evaluate(() => document.getElementById('newCardDialog').showModal());
      await page.fill('#newCardColumnInput', 'demo-project');
      await page.fill('#newCardTextInput', REQUEST);
      await page.click('#newCardSubmit');
      await page.getByText('タスクに分割中…').waitFor();
      assert.equal(await page.locator('#newCardSubmit').isDisabled(), true);
      await page.getByText('2件に分けて追加しました').waitFor();
      assert.equal(await page.locator('#newCardSubmit').isDisabled(), false);
      await page.click('#newCardDialogCloseBtn');

      await page.locator('.group-card', { hasText: '検索欄を追加する' }).click();
      const saved = page.waitForResponse('**/api/steps');
      await page.locator('#cardDialog').getByRole('checkbox', { name: '検索欄を実装する' }).click();
      assert.equal((await saved).status(), 200);
      assert.equal(await page.locator('.modal-task > input').isChecked(), false);
    });
    assert.match(fs.readFileSync(memoPathsOf(ctx)[0], 'utf-8'), /- \[x\] 検索欄を実装する/);
  } finally {
    await browser.close();
  }
});
