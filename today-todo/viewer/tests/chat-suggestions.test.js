'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setupFixture, startViewerServer, writeStatefulFakeClaude, readCalls } = require('./helpers');

const MESSAGE = '検索欄を付けたい。あとCSVも直したい';
const SUGGESTED = [
  { title: '検索欄を追加する', steps: ['画面を決める', '実装する'], column: 'demo-project' },
  { title: 'CSVを直す', steps: [], column: '知らない列' },
];

// `-p` は候補の抜き出しとして suggest.json の内容を返し、それ以外は状態を持つ偽の claude に渡す。
function setup({ subProjects = ['.'], suggestDelaySec = 0, fakeOptions = {} } = {}) {
  const fixture = setupFixture();
  const backlogs = subProjects.map((sub) => {
    const p = path.join(fixture.projectDir, sub, 'docs', 'tasks', 'backlog.md');
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, '### 既存\n- [ ] #1 既存\n');
    return p;
  });
  const jobsDir = path.join(fixture.root, 'jobs');
  const callLogPath = path.join(fixture.root, 'calls.log');
  const realBin = path.join(fixture.root, 'bg');
  writeStatefulFakeClaude(realBin, { jobsDir, callLogPath, ...fakeOptions });
  const binDir = path.join(fixture.root, 'bin');
  fs.mkdirSync(binDir);
  const suggestPath = path.join(fixture.root, 'suggest.json');
  const inputPath = path.join(fixture.root, 'input.json');
  const suggest = (tasks) => fs.writeFileSync(suggestPath, JSON.stringify({ structured_output: { tasks } }));
  suggest(SUGGESTED);
  fs.writeFileSync(path.join(binDir, 'claude'), `#!/bin/sh
if [ "$1" = "-p" ]; then
  for last; do :; done
  printf '%s' "$last" > "${inputPath}"
  sleep ${suggestDelaySec}
  cat "${suggestPath}"
else
  exec "${path.join(realBin, 'claude')}" "$@"
fi
`, { mode: 0o755 });
  const env = {
    VIEWER_TODO_DIR: fixture.todoDir, VIEWER_DATA_DIR: fixture.dataDir, VIEWER_SPLIT_REQUEST: '1',
    VIEWER_CLAUDE_JOBS_DIR: jobsDir, VIEWER_STOP_SETTLE_MS: '0', PATH: `${binDir}${path.delimiter}${process.env.PATH}`,
  };
  return {
    fixture, backlogs, env, jobsDir, suggest, suggestPath,
    readInput: () => JSON.parse(fs.readFileSync(inputPath, 'utf-8')),
    launches: () => readCalls(callLogPath).filter((l) => l.startsWith('--bg')),
  };
}

async function withChat(ctx, fn) {
  const server = await startViewerServer(ctx.env);
  const post = async (url, body) => {
    const res = await fetch(`${server.baseUrl}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  };
  const chat = async () => (await fetch(`${server.baseUrl}/api/chat`)).json();
  const file = ctx.fixture.todoFile;
  try {
    const { data } = await post('/api/sessions/create', { cwd: ctx.fixture.projectDir, text: MESSAGE, chat: true });
    await fn({ server, post, chat, file, jobId: data.jobId });
  } finally {
    await server.stop();
  }
}

// AC-CT-SRV-1・AC-CT-SRV-2
test('発言から候補を保存して新しい順に返し、知らない列は空にし、同じ題名は重ねない', async () => {
  const ctx = setup();
  await withChat(ctx, async ({ post, chat, file, jobId }) => {
    assert.deepEqual((await post('/api/chat/suggestions', { jobId, text: MESSAGE, file })).data, { added: 2 });
    assert.deepEqual((await chat()).suggestions.map(({ title, steps, column }) => ({ title, steps, column })), [
      { title: 'CSVを直す', steps: [], column: '' },
      { title: '検索欄を追加する', steps: ['画面を決める', '実装する'], column: 'demo-project' },
    ]);
    const first = ctx.readInput();
    assert.equal(first.message, MESSAGE);
    assert.deepEqual(first.columns, ['demo-project']);
    assert.deepEqual((await post('/api/chat/suggestions', { jobId, text: 'もう一度', file })).data, { added: 0 });
    assert.deepEqual(ctx.readInput().known.sort(), ['CSVを直す', '検索欄を追加する']);
  });
});

// AC-CT-SRV-1
test('直前の会話を渡し、0件と失敗では何も保存しない', async () => {
  const ctx = setup();
  await withChat(ctx, async ({ post, chat, file, jobId }) => {
    const transcript = path.join(ctx.fixture.root, 't.jsonl');
    fs.writeFileSync(transcript, [
      { type: 'user', message: { content: 'ビルドが遅い' } },
      { type: 'assistant', message: { content: [{ type: 'text', text: 'キャッシュを入れましょうか' }] } },
      { type: 'user', message: { content: 'それやって' } },
    ].map((l) => JSON.stringify(l)).join('\n'));
    const statePath = path.join(ctx.jobsDir, jobId, 'state.json');
    fs.writeFileSync(statePath, JSON.stringify({ ...JSON.parse(fs.readFileSync(statePath, 'utf-8')), linkScanPath: transcript }));
    ctx.suggest([]);
    assert.deepEqual(await post('/api/chat/suggestions', { jobId, text: 'それやって', file }), { status: 200, data: { added: 0 } });
    assert.deepEqual(ctx.readInput().context, [{ role: 'user', text: 'ビルドが遅い' }, { role: 'assistant', text: 'キャッシュを入れましょうか' }]);
    fs.writeFileSync(ctx.suggestPath, 'not json');
    assert.deepEqual(await post('/api/chat/suggestions', { jobId, text: 'x', file }), { status: 200, data: { added: 0 } });
    assert.deepEqual((await chat()).suggestions, []);
    assert.equal((await post('/api/chat/suggestions', { jobId: 'nope', text: 'x', file })).status, 404);
    assert.equal((await post('/api/chat/suggestions', { jobId, text: ' ', file })).status, 400);
  });
});

// AC-CT-SRV-3・AC-CT-SRV-4
test('追加した候補だけがbacklog.mdに載り、セッションは起動せず、二重追加は409になる', async () => {
  const ctx = setup();
  await withChat(ctx, async ({ server, post, chat, file, jobId }) => {
    await post('/api/chat/suggestions', { jobId, text: MESSAGE, file });
    const [csv, search] = (await chat()).suggestions;
    const before = ctx.launches().length;
    const body = { id: search.id, file, title: '一覧に検索欄を追加する', column: 'demo-project' };
    assert.equal((await post('/api/chat/suggestions/accept', { ...body, title: ' ' })).status, 400);
    assert.equal((await post('/api/chat/suggestions/accept', { ...body, column: '' })).status, 400);
    const ok = await post('/api/chat/suggestions/accept', body);
    assert.deepEqual(ok, { status: 200, data: { cards: [{ number: 2, text: '一覧に検索欄を追加する' }], mirroredToAggregate: true } });
    assert.equal((await post('/api/chat/suggestions/accept', body)).status, 409);
    assert.equal((await post('/api/chat/suggestions/dismiss', { id: csv.id })).status, 200);
    assert.equal((await post('/api/chat/suggestions/dismiss', { id: 'none' })).status, 404);
    assert.deepEqual((await chat()).suggestions, []);
    assert.equal(ctx.launches().length, before);

    const board = await (await fetch(`${server.baseUrl}/api/board?file=${file}`)).json();
    const card = board.columns[0].groups.find((g) => g.title.endsWith('▸ 一覧に検索欄を追加する'));
    assert.deepEqual(card.tasks[0].steps.map((s) => s.text), ['画面を決める', '実装する']);
  });
  const md = fs.readFileSync(ctx.backlogs[0], 'utf-8');
  assert.doesNotMatch(md, /CSV/);
  const memo = fs.readFileSync(path.join(path.dirname(ctx.backlogs[0]), md.match(/\]\((inbox\/[^)]+)\)/)[1]), 'utf-8');
  assert.match(memo, new RegExp(`## 依頼文\\n\\n${MESSAGE}\\n$`));
});

// AC-CT-SRV-5
test('返信でjobIdが替わっても候補が付いていき、閉じたら消える', async () => {
  // stop後も稼働中と判定させ、CLIにコピー（別jobId）を起動させる。
  const ctx = setup({ fakeOptions: { runningResumesAfterStop: 1, newState: 'done' } });
  await withChat(ctx, async ({ post, chat, file, jobId }) => {
    await post('/api/chat/suggestions', { jobId, text: MESSAGE, file });
    const reply = await post('/api/sessions/reply', { jobId, text: '続き' });
    const newJobId = reply.data.jobId;
    assert.notEqual(newJobId, jobId);
    assert.deepEqual((await chat()).suggestions.map((s) => s.jobId), [newJobId, newJobId]);
    assert.equal((await post('/api/chat/close', { jobId: newJobId })).status, 200);
    assert.deepEqual((await chat()).suggestions, []);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ctx.fixture.dataDir, 'chat-suggestions.json'), 'utf-8')), []);
  });
});

let chromium = null;
try {
  ({ chromium } = require('playwright'));
} catch {}

// AC-CT-1〜4
test('チャットで話すと候補が溜まり、直して追加するとボードに載る。編集中の内容は定期更新で消えない', async (t) => {
  if (!chromium) return t.skip('playwright が無い環境');
  let browser;
  try {
    browser = await chromium.launch();
  } catch (err) {
    return t.skip(`ブラウザを起動できない環境: ${err.message}`);
  }
  const ctx = setup({ subProjects: ['a', 'b'], suggestDelaySec: 1 });
  const server = await startViewerServer(ctx.env);
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('https://cdn.jsdelivr.net/**', (route) => route.abort());
    await page.goto(server.baseUrl.replace('127.0.0.1', 'localhost'));
    await page.locator('.group-card').first().waitFor();
    await page.click('#chatFab');
    await page.getByText('話した内容から、タスクの候補がここに溜まります').waitFor();
    await page.fill('#chatInput', MESSAGE);
    await page.press('#chatInput', 'Enter');
    await page.getByText('タスクを探しています…').waitFor();
    const items = page.locator('.chat-suggestion');
    await items.nth(1).waitFor();
    await page.getByText('タスクを探しています…').waitFor({ state: 'detached' });

    const csv = items.nth(0);
    await csv.getByRole('button', { name: '追加' }).click();
    await csv.getByText('追加先の列を選んでください').waitFor();
    await csv.getByLabel('タスク').fill('CSVの文字コードを直す');
    await page.evaluate(() => refreshChat());
    assert.equal(await csv.getByLabel('タスク').inputValue(), 'CSVの文字コードを直す');
    assert.equal(await csv.getByLabel('タスク').evaluate((el) => el === document.activeElement), true);
    await csv.getByLabel('追加先の列').selectOption('demo-project');
    await csv.getByLabel('書き込み先').selectOption({ label: 'b' });
    await csv.getByRole('button', { name: '追加' }).click();
    await page.locator('.group-card', { hasText: 'CSVの文字コードを直す' }).waitFor();
    assert.equal(await items.count(), 1);
    assert.match(fs.readFileSync(ctx.backlogs[1], 'utf-8'), /#2 CSVの文字コードを直す/);

    let message = '';
    page.once('dialog', (d) => { message = d.message(); d.dismiss(); });
    await page.locator('#chatSessionTabs').getByRole('button', { name: 'セッションを閉じる' }).click();
    assert.match(message, /未追加のタスク候補 1件も消えます/);
    await items.getByRole('button', { name: '捨てる' }).click();
    await page.getByText('話した内容から、タスクの候補がここに溜まります').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.stop();
  }
});
