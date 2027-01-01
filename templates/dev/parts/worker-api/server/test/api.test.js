import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { reserveBudget, toJstDate } from '../src/budget.js';
import { handleRequest } from '../src/index.js';
import { groupByLine } from '../src/line.js';
import { createWorkRequest, openLocalEnv } from './helpers.js';

const NOW = Date.parse('2026-01-31T12:00:00+09:00');
const DAY_MS = 24 * 60 * 60 * 1000;
let proxy;
let env;

before(async () => { proxy = await openLocalEnv(); });
after(() => proxy?.dispose());
beforeEach(async () => {
  await proxy.env.DB.exec('DELETE FROM daily_usage');
  // 回数の上限を見ないテストが、ほかのテストの回数に影響されないようにする
  env = { ...proxy.env, DAILY_BUDGET: '5', ALLOWED_ORIGINS: 'https://app.test', LINE_LIMITER: { limit: async () => ({ success: true }) } };
});

const usedOn = async (day) => (await env.DB.prepare('SELECT used FROM daily_usage WHERE day = ?').bind(day).first())?.used ?? 0;

test('同時に来ても、1日の上限を超えて通さない', async () => {
  const responses = await Promise.all(Array.from({ length: 20 }, () => handleRequest(createWorkRequest(), env, NOW)));
  const statuses = responses.map((response) => response.status);
  assert.equal(statuses.filter((status) => status === 200).length, 5);
  assert.equal(statuses.filter((status) => status === 503).length, 15);
  assert.equal(await usedOn('2026-01-31'), 5);
});

test('残りより大きい量は押さえず、残りはそのまま使える', async () => {
  const reserve = (amount) => reserveBudget(env.DB, { amount, limit: 10, nowMs: NOW });
  assert.deepEqual([await reserve(7), await reserve(4), await reserve(3), await reserve(1)], [true, false, true, false]);
  assert.equal(await reserveBudget(env.DB, { amount: 11, limit: 10, nowMs: NOW + DAY_MS }), false);
});

test('上限は日本時間の0時に戻る', async () => {
  const endOfDay = Date.parse('2026-01-31T23:59:59+09:00');
  assert.equal(await reserveBudget(env.DB, { amount: 5, limit: 5, nowMs: endOfDay }), true);
  assert.equal(await reserveBudget(env.DB, { amount: 1, limit: 5, nowMs: endOfDay }), false);
  assert.equal(await reserveBudget(env.DB, { amount: 1, limit: 5, nowMs: endOfDay + 1000 }), true);
  assert.equal(toJstDate(endOfDay + 1000), '2026-02-01');
});

test('上限の設定が無い・読めないときは、通さずに止まる', async () => {
  for (const DAILY_BUDGET of [undefined, '', 'たくさん']) {
    assert.notEqual((await handleRequest(createWorkRequest(), { ...env, DAILY_BUDGET }, NOW)).status, 200);
  }
  assert.equal(await usedOn('2026-01-31'), 0);
});

test('1つの回線の回数の上限を超えたら断る。別の回線は通る', async () => {
  const limited = { ...env, DAILY_BUDGET: '1000', LINE_LIMITER: proxy.env.LINE_LIMITER };
  const statuses = [];
  for (let i = 0; i < 121; i++) statuses.push((await handleRequest(createWorkRequest({ address: `2001:db8:1:200::${i.toString(16)}` }), limited, NOW)).status);
  assert.deepEqual([statuses[119], statuses[120]], [200, 429]);
  assert.equal((await handleRequest(createWorkRequest({ address: '192.0.2.9' }), limited, NOW)).status, 200);
});

test('回線の単位は、IPv6 の書き方が違っても同じになる', () => {
  assert.equal(groupByLine('2001:DB8:1:200::1'), groupByLine('2001:0db8:0001:02ff:0000:0000:0000:0001'));
  assert.notEqual(groupByLine('2001:db8:1:200::1'), groupByLine('2001:db8:1:300::1'));
  assert.equal(groupByLine('::ffff:192.0.2.1'), '192.0.2.1');
});

test('大きすぎる本文は、長さを偽っても途中で断り、量を使わない', async () => {
  let sent = 0;
  const endless = new ReadableStream({ pull(controller) { sent += 1; controller.enqueue(new Uint8Array(4096)); } });
  assert.equal((await handleRequest(createWorkRequest({ body: endless }), env, NOW)).status, 413);
  assert.ok(sent < 20, `${sent} 回読んだ`);
  assert.equal(await usedOn('2026-01-31'), 0);
});

test('形の違う本文は断り、量を使わない', async () => {
  for (const body of ['', '{', '[]', 'null', '{}', '{"text":5}']) assert.equal((await handleRequest(createWorkRequest({ body }), env, NOW)).status, 400, body);
  assert.equal(await usedOn('2026-01-31'), 0);
});

test('許した画面からだけ、ブラウザが答えを読める', async () => {
  const allowedOrigin = async (origin) => (await handleRequest(createWorkRequest({ headers: { Origin: origin } }), env, NOW)).headers.get('Access-Control-Allow-Origin');
  assert.equal(await allowedOrigin('https://app.test'), 'https://app.test');
  assert.equal(await allowedOrigin('https://app.test.evil.example'), null);
});

test('中で失敗しても、くわしい中身を外に出さない', async (t) => {
  t.mock.method(console, 'error', () => {});
  const broken = { ...env, DB: { prepare() { throw new Error('secret detail'); } } };
  const response = await handleRequest(createWorkRequest(), broken, NOW);
  assert.deepEqual([response.status, await response.json()], [500, { error: 'server_error' }]);
});
