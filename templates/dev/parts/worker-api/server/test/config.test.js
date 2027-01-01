// 確認用と本番の設定が混ざらず、片方だけに足した設定が無いことを確かめる。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { unstable_readConfig as readConfig } from 'wrangler';

const config = fileURLToPath(new URL('../wrangler.jsonc', import.meta.url));
const preview = readConfig({ config });
const production = readConfig({ config, env: 'production' });

test('確認用と本番は、名前・データベース・回数の数え場所が別', () => {
  assert.notEqual(preview.name, production.name);
  const ids = (settings) => [...settings.d1_databases.map((db) => db.database_id), ...settings.ratelimits.map((limit) => limit.namespace_id)];
  assert.deepEqual(ids(preview).filter((id) => ids(production).includes(id)), []);
});

test('確認用と本番に、同じ名前の設定がそろっている', () => {
  const names = (settings) => ({
    vars: Object.keys(settings.vars).sort(),
    databases: settings.d1_databases.map((db) => db.binding).sort(),
    limits: settings.ratelimits.map((limit) => limit.name).sort(),
  });
  assert.deepEqual(names(production), names(preview));
});

test('版ごとの URL を出さない', () => {
  assert.deepEqual([preview.preview_urls, production.preview_urls], [false, false]);
});
