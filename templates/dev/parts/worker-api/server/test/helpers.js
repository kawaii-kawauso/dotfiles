import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';

const migrations = new URL('../migrations/', import.meta.url);

/** 手元の本物の D1 と回数制限を、空の状態で用意する */
export async function openLocalEnv() {
  const proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)), persist: false });
  for (const name of readdirSync(migrations).filter((file) => file.endsWith('.sql')).sort()) {
    for (const sql of splitSqlQuery(readFileSync(new URL(name, migrations), 'utf8'))) await proxy.env.DB.prepare(sql).run();
  }
  return proxy;
}

export function createWorkRequest({ body = '{"text":"abc"}', address = '192.0.2.1', headers = {} } = {}) {
  return new Request('https://api.test/v1/work', { method: 'POST', body, headers: { 'CF-Connecting-IP': address, ...headers }, duplex: 'half' });
}
