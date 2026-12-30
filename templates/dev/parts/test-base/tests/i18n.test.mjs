import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolveLanguage, setLanguage, t } from '../src/i18n.js';
import { EN } from '../src/locales/en.js';

const source = new URL('../src/', import.meta.url);
const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff]/;
const T_CALL = /\bt\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
// 訳さずに出す行（言語の名前など）に、この印をコメントで付ける
const UNTRANSLATED_MARK = 'i18n-ignore';

const files = readdirSync(source, { recursive: true }).map(String)
  .filter((name) => /\.(m?js|jsx|ts|tsx)$/.test(name) && !/(^|[\\/])locales[\\/]/.test(name))
  .map((name) => ({ name, text: blankOutComments(readFileSync(new URL(name.replaceAll('\\', '/'), source), 'utf8')) }));

// 文字列の中の // を注釈と間違えないよう、文字列を先に読み飛ばす
function blankOutComments(text) {
  return text.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (part) => {
    if (!part.startsWith('/')) return part;
    return part.includes(UNTRANSLATED_MARK) ? UNTRANSLATED_MARK : part.replace(/[^\n]/g, ' ');
  });
}

const unescape = (text) => text.replace(/\\(.)/g, (_, letter) => (letter === 'n' ? '\n' : letter));
const keys = new Set(files.flatMap(({ text }) => [...text.matchAll(T_CALL)].map((call) => unescape(call[2]))));

afterEach(() => setLanguage('ja'));

test('画面に出る日本語は、すべて t() を通す', () => {
  const leftovers = files.flatMap(({ name, text }) => text.replace(T_CALL, (call) => call.replace(/[^\n]/g, ' ')).split('\n')
    .map((line, i) => ({ line, where: `${name}:${i + 1}` }))
    .filter(({ line }) => JAPANESE.test(line) && !line.includes(UNTRANSLATED_MARK))
    .map(({ line, where }) => `${where} ${line.trim()}`));
  assert.deepEqual(leftovers, []);
});

test('t() に渡す文に、値を直に埋め込まない（{名前} を使う）', () => {
  assert.deepEqual([...keys].filter((key) => key.includes('${')), []);
});

test('英語の辞書に、画面の文がすべてあり、使っていない文は無い', () => {
  assert.deepEqual([...keys].filter((key) => !Object.hasOwn(EN, key)), [], '訳が無い');
  assert.deepEqual(Object.keys(EN).filter((key) => !keys.has(key)), [], '使っていない');
});

test('英語の訳は、日本語と同じ {名前} を使う', () => {
  const names = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((found) => found[1]).sort().join();
  assert.deepEqual(Object.entries(EN).filter(([ja, en]) => names(ja) !== names(en)).map(([ja]) => ja), []);
});

test('訳が無い文は日本語のまま出し、{名前} には値を入れる', () => {
  setLanguage('en');
  assert.equal(t('辞書に無い{count}件', { count: 0 }), '辞書に無い0件');
});

test('選んだ言語を優先し、無ければ端末の言語で決める', () => {
  assert.equal(resolveLanguage('en', 'ja-JP'), 'en');
  assert.equal(resolveLanguage(null, 'ja-JP'), 'ja');
  assert.equal(resolveLanguage('xx', 'fr-FR'), 'en');
  assert.equal(resolveLanguage(null, undefined), 'en');
});
