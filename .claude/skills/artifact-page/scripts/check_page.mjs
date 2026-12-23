#!/usr/bin/env node
// テンプレートから作ったページを公開前に確かめる。
// 使い方: node check_page.mjs <index.html> [スクリーンショットの保存先ディレクトリ]
// 終了コード: 0=問題なし 1=問題あり 2=ブラウザが無く描画を確かめられなかった
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
  console.error('使い方: node check_page.mjs <index.html> [保存先]');
  process.exit(1);
}
const outDir = process.argv[3] || path.join(os.tmpdir(), 'artifact-page-check');
fs.mkdirSync(outDir, { recursive: true });
const html = fs.readFileSync(file, 'utf8');
const problems = [];

const left = [...new Set(html.match(/\{\{[A-Z]+\}\}/g) || [])];
if (left.length) problems.push(`埋めていない差し込み: ${left.join(' ')}`);
if (!/<meta name="claude:search" content="[^"{]{20,}">/.test(html)) problems.push('claude:search が空か短すぎる');

const m = html.match(/<script type="application\/json" id="questions">([\s\S]*?)<\/script>/);
let qs = [];
if (!m) problems.push('問いのJSON（id="questions"）が無い');
else {
  try { qs = JSON.parse(m[1]); } catch (e) { problems.push(`問いのJSONが読めない: ${e.message}`); }
  if (/</.test(m[1])) problems.push('問いのJSONに < がある（\\u003c に置き換える）');
}
if (!Array.isArray(qs)) { problems.push('問いのJSONが配列でない'); qs = []; }
qs.forEach((q, i) => {
  const n = `問い${i + 1}`;
  const opts = q.options || [];
  if (!q.title) problems.push(`${n}: title が無い`);
  if (opts.length < 2) problems.push(`${n}: 選択肢が2つ未満`);
  const values = opts.map(o => o.value);
  if (new Set(values).size !== values.length) problems.push(`${n}: value が重複`);
  if (values.some(v => !/^[A-Za-z0-9_-]+$/.test(v || ''))) problems.push(`${n}: value は英数字・_・- だけにする`);
  if (opts.filter(o => o.rec).length > 1) problems.push(`${n}: おすすめが2つ以上`);
  if (q.decided && !values.includes(q.decided)) problems.push(`${n}: decided が選択肢に無い`);
});
const dir = path.dirname(path.resolve(file));
const srcs = [...html.matchAll(/(?:src="|"img"\s*:\s*")([^"\s>]+\.(?:png|jpe?g|gif|webp|svg))/g)].map(x => x[1]);
for (const s of new Set(srcs)) {
  if (!/^(data:|https?:)/.test(s) && !fs.existsSync(path.join(dir, s))) problems.push(`画像が無い: ${s}`);
}
console.log(`問い ${qs.length}件（決定済み ${qs.filter(q => q.decided).length}件）、画像の参照 ${new Set(srcs).size}件`);

let pw;
try { pw = createRequire(import.meta.url)('playwright'); } catch {
  try { pw = createRequire(path.join(process.cwd(), 'x'))('playwright'); } catch { pw = null; }
}
if (!pw) {
  problems.forEach(p => console.log(`NG ${p}`));
  console.log('playwright が読み込めないので描画は確かめていない');
  process.exit(problems.length ? 1 : 2);
}

// playwright は入っていてもブラウザ本体が無い環境がある。例外で落とすと終了コード2にならず、問題の一覧も出ない
const browser = await pw.chromium.launch().catch(e => {
  problems.forEach(p => console.log(`NG ${p}`));
  console.log(`ブラウザを起動できないので描画は確かめていない（${e.message.split('\n')[0]}）`);
  process.exit(problems.length ? 1 : 2);
});
const shots = [];
for (const [w, h] of [[390, 844], [1280, 900]]) {
  for (const theme of ['light', 'dark']) {
    const tag = `${w}px-${theme}`;
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', c => { if (c.type() === 'error' && !/fonts\.(googleapis|gstatic)/.test(c.text())) errors.push(c.text()); });
    await page.goto(pathToFileURL(path.resolve(file)).href, { waitUntil: 'load', timeout: 20000 }).catch(e => errors.push(`読み込み: ${e.message}`));
    await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
    const r = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      rendered: document.querySelectorAll('#qs .q').length,
      broken: [...document.images].filter(i => i.complete && i.naturalWidth === 0).map(i => i.getAttribute('src')),
      wide: [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.scroll')).slice(0, 3).map(e => e.tagName + (e.className ? '.' + e.className : '')),
    }));
    if (r.over > 1) problems.push(`${tag}: 横に ${r.over}px はみ出す（${r.wide.join(', ')}）`);
    if (r.rendered !== qs.length) problems.push(`${tag}: 問いが ${r.rendered}/${qs.length} 件しか描かれていない`);
    if (r.broken.length) problems.push(`${tag}: 表示できない画像 ${r.broken.join(' ')}`);
    if (w === 390 && theme === 'light') {
      for (const [i, q] of qs.entries()) {
        if (q.decided) continue;
        const o = q.options[q.options.length - 1];
        const name = q.id || `q${i + 1}`;
        await page.click(`label:has(> input[name="${name}"][value="${o.value}"])`).catch(e => problems.push(`問い${i + 1}: 押せない（${e.message.split('\n')[0]}）`));
        const out = await page.textContent('#out');
        if (!out.includes(`${i + 1}=${o.label}`)) problems.push(`問い${i + 1}: 選んだ「${o.label}」が送る文に入らない`);
      }
    }
    errors.forEach(e => problems.push(`${tag}: ${e}`));
    const shot = path.join(outDir, `${path.basename(dir)}-${tag}.png`);
    await page.screenshot({ path: shot, fullPage: true });
    shots.push(shot);
    await page.close();
  }
}
await browser.close();

problems.forEach(p => console.log(`NG ${p}`));
console.log(problems.length ? `問題 ${problems.length}件` : 'OK 型は問題なし。中身の確かめと uiux-review（SKILL.md「新しく作る」の5と6）は別に行う');
console.log(`スクリーンショット: ${shots.join(' ')}`);
process.exit(problems.length ? 1 : 0);
