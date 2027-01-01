// テストに要る物（依存とブラウザ）をそろえる。そろっていれば一瞬で終わる。
// npm test の前に必ず走るよう、package.json の pretest から呼ぶ（README.md）。
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const stampFile = `${root}node_modules/.setup-stamp`;
const run = (command) => execSync(command, { cwd: root, stdio: 'inherit' });

function hashDependencies() {
  const hash = createHash('sha256').update(process.version);
  for (const name of ['package.json', 'package-lock.json']) hash.update(readFileSync(root + name));
  return hash.digest('hex');
}

function installDependencies() {
  if (!existsSync(`${root}package-lock.json`)) throw new Error('package-lock.json が無い。npm install を1回流してコミットする');
  if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === hashDependencies()) return;
  console.log('依存を入れる（npm ci）');
  run('npm ci --no-audit --no-fund');
  writeFileSync(stampFile, hashDependencies());
}

async function prepareBrowser() {
  if (!existsSync(`${root}node_modules/playwright`)) return;
  const { findChromium } = await import('../tests/screen/browser.mjs');
  if (await findChromium()) return;
  console.log('ブラウザを入れる（playwright install chromium）');
  run('npx playwright install chromium');
  if (!(await findChromium())) throw new Error('ブラウザを用意できない。画面の確認を飛ばさず、この失敗を報告する');
}

installDependencies();
await prepareBrowser();
