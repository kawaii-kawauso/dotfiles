import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSafeSave } from '../src/safe-save.js';

function createStorage(initial = {}, { capacity = Infinity } = {}) {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    get length() { return entries.size; },
    key: (i) => [...entries.keys()][i] ?? null,
    getItem: (name) => entries.get(name) ?? null,
    setItem(name, value) {
      const used = [...entries].reduce((sum, [n, v]) => sum + (n === name ? 0 : n.length + v.length), 0);
      if (used + name.length + value.length > capacity) throw new Error('QuotaExceededError');
      entries.set(name, value);
    },
  };
}

const openSave = (storage, overrides = {}) => createSafeSave({
  key: 'app', schema: 2, storage, now: () => '2026-01-31T00:00:00.000Z',
  migrate: (data, from) => (from === 1 ? { coins: data.gold } : data),
  isValid: (data) => typeof data?.coins === 'number',
  ...overrides,
});
const saved = (schema, data) => JSON.stringify({ schema, data });

test('書いた物を、次の起動で読める', () => {
  const storage = createStorage();
  const first = openSave(storage);
  assert.equal(first.read().status, 'empty');
  assert.deepEqual(first.write({ coins: 5 }), { ok: true });
  assert.deepEqual(openSave(storage).read(), { status: 'ok', data: { coins: 5 }, isWritable: true });
});

test('古い形は今の形に直して読む', () => {
  assert.deepEqual(openSave(createStorage({ app: saved(1, { gold: 7 }) })).read().data, { coins: 7 });
});

for (const [name, raw] of [
  ['途中で切れた文字列', '{"schema":2,"data":{"coi'],
  ['形の番号が無い', '{"coins":1}'],
  ['中身が今の形でない', saved(2, { coins: '5' })],
  ['空の文字列', ''],
  ['null', 'null'],
]) {
  test(`読めないデータ（${name}）は退避し、新しく保存しても元の文字列が残る`, () => {
    const storage = createStorage({ app: raw });
    const save = openSave(storage);
    assert.deepEqual(save.read(), { status: 'unreadable', data: null, isWritable: true });
    assert.equal(save.write({ coins: 0 }).ok, true);
    assert.deepEqual(save.listQuarantined().map((kept) => kept.raw), [raw]);
  });
}

test('古い形を直す処理が落ちても、元の文字列が残る', () => {
  const raw = saved(1, null);
  const save = openSave(createStorage({ app: raw }));
  assert.equal(save.read().status, 'unreadable');
  assert.equal(save.listQuarantined()[0].raw, raw);
});

test('同じ読めないデータは、何度起動しても1つだけ退避する', () => {
  const storage = createStorage({ app: 'x' });
  openSave(storage).read();
  openSave(storage, { now: () => '2026-02-01T00:00:00.000Z' }).read();
  assert.equal(openSave(storage).listQuarantined().length, 1);
});

test('別の読めないデータが来ても、前に退避した物は消えない', () => {
  const storage = createStorage({ app: 'x' });
  openSave(storage).read();
  storage.entries.set('app', 'y');
  openSave(storage, { now: () => '2026-02-01T00:00:00.000Z' }).read();
  assert.deepEqual(openSave(storage).listQuarantined().map((kept) => kept.raw), ['x', 'y']);
});

test('空きが無くて退避できないときは、書くのを断って元を残す', () => {
  const storage = createStorage({ app: 'x'.repeat(50) }, { capacity: 60 });
  const save = openSave(storage);
  assert.equal(save.read().isWritable, false);
  assert.equal(save.write({ coins: 0 }).reason, 'not-quarantined');
  assert.equal(storage.getItem('app'), 'x'.repeat(50));
});

test('新しい版の保存は、書くのを断って元を残す', () => {
  const raw = saved(3, { coins: 1, added: true });
  const storage = createStorage({ app: raw });
  const save = openSave(storage);
  assert.equal(save.read().status, 'newer');
  assert.equal(save.write({ coins: 0 }).reason, 'newer');
  assert.equal(storage.getItem('app'), raw);
});

test('読む前には書けない', () => {
  const storage = createStorage({ app: 'x' });
  assert.equal(openSave(storage).write({ coins: 0 }).reason, 'not-read');
  assert.equal(storage.getItem('app'), 'x');
});

test('数でない値や今の形でない物は書かず、前の保存を残す', () => {
  const raw = saved(2, { coins: 3 });
  const storage = createStorage({ app: raw });
  const save = openSave(storage);
  save.read();
  assert.match(save.write({ coins: 1, log: [{ size: NaN }] }).detail, /log\.0\.size/);
  assert.equal(save.write({ coins: Infinity }).reason, 'invalid');
  assert.equal(save.write({}).reason, 'invalid');
  assert.equal(storage.getItem('app'), raw);
});

test('空きが無くて書けないときは失敗を返し、前の保存を残す', () => {
  const raw = saved(2, { coins: 3 });
  const storage = createStorage({ app: raw }, { capacity: 40 });
  const save = openSave(storage);
  save.read();
  assert.equal(save.write({ coins: 3, note: 'x'.repeat(50) }).reason, 'storage-failed');
  assert.equal(storage.getItem('app'), raw);
});

test('保存を許さない端末でも落ちず、使えないことを返す', () => {
  const blocked = { getItem() { throw new Error('SecurityError'); } };
  const save = openSave(blocked);
  assert.equal(save.read().status, 'unavailable');
  assert.equal(save.write({ coins: 0 }).reason, 'unavailable');
  assert.deepEqual(save.listQuarantined(), []);
});
