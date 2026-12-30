// ひな形の見本のまま（アイコン・起動画面・版・アプリの ID）ストアに出さないための検査。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NATIVE_VERSION_FILES, applyAndroidVersion, applyIosVersion, readSpecVersion, toBuildNumber } from '../scripts/sync-native-version.mjs';

const root = new URL('../', import.meta.url);
const ANDROID_RES = 'android/app/src/main/res/';
const IOS_ASSETS = 'ios/App/App/Assets.xcassets/';
const IOS_ICON = `${IOS_ASSETS}AppIcon.appiconset/AppIcon-512@2x.png`;
// 画面の HTML の置き場所。違う所に置くなら足す
const HTML_CANDIDATES = ['index.html', 'src/index.html', 'public/index.html', 'www/index.html'];

// npx cap add が置く見本の画像の md5。Capacitor 8.6.2 と 9.2.1 で同じ物だった
const SAMPLE_IMAGE_MD5 = new Set([
  '055a69553b16b0bf5f72094a2e459fc7',
  '0ac741c9e1701ee14dd05ea131f7cfd8',
  '14cde87848553e24d7106f56eb8ceb6f',
  '15cdded29b9877ac98c5931024c5da5d',
  '1956941339dd5fe36d5c66601c89a08d',
  '2c1b668364e815256f67b71dcdfa4d6e',
  '4e9584ecc16d1fc75afb798688ce576f',
  '5689511ee4e41a367d0342f37ac48bdf',
  '5b77e8aec8b17eed320a97567c7cb8bf',
  '5eb10d16c81338abe8bbc033d49638a8',
  '73b1e06d769fa08a9c3b8328cc15fd75',
  '7ed1b3739b83215d0c4a0b4a7f2dcab4',
  '85addb4159ecd3f76f02fbacd5ec86de',
  '958532b95c3e7d4997327dc977b80600',
  '9e029293ab1ae8e3a6a7b7d0b7177e46',
  'a3285eeaedda8201f04e7737b9df8421',
  'a49547a32c7d9b529af607b033811d81',
  'acc976d4a36479233371a53021525c0c',
  'b5b1b22b59abe686c1df0d74a423d034',
  'b8c72969bc1f78aab71a76035360d4af',
  'c890fa4af62a63486d5dea62441ce7ab',
  'd855a76a5070c8e6fcfd83a27549bdce',
  'df100b2a36bdb98b711cca58941728de',
  'ed3696b7c52d9747411a475dbe3fa34a',
  'f43e5674865a00186dd76183cf1f2f8e',
  'f7a80786dd355bd39014e58027aa6e19',
  'f87e988387b07d843905f38b084929fb',
]);

const read = (path) => readFileSync(new URL(path, root), 'utf8');
const exists = (path) => existsSync(new URL(path, root));
const skipUnless = (path) => (exists(path) ? false : `${path} がまだ無い`);

function listPngs(directory) {
  return readdirSync(new URL(directory, root), { recursive: true })
    .map((name) => directory + String(name).replaceAll('\\', '/'))
    .filter((path) => path.endsWith('.png'));
}

function listSampleImages(directory) {
  return listPngs(directory).filter((path) => SAMPLE_IMAGE_MD5.has(createHash('md5').update(readFileSync(new URL(path, root))).digest('hex')));
}

test('版が上がるほど、ビルド番号が大きくなる', () => {
  const versions = ['0.0.1', '0.99.9', '0.165.0', '0.165.1', '0.999.999', '1.0.0', '1.0.1', '2099.999.999'];
  const numbers = versions.map(toBuildNumber);
  assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b));
  assert.equal(new Set(numbers).size, versions.length);
});

test('ストアが受け付けない版は、書き込む前に止まる', () => {
  for (const version of ['1.0', '1.1000.0', '1.0.0-beta', 'v1.0.0', '0.0.0', '2101.0.0', '']) assert.throws(() => toBuildNumber(version), version);
});

test('Android と iOS の版の行を書き換え、行が無ければ止まる', () => {
  assert.equal(applyAndroidVersion('  versionCode 1\n  versionName "1.0"\n', '1.2.3'), '  versionCode 1002003\n  versionName "1.2.3"\n');
  assert.equal(applyIosVersion('CURRENT_PROJECT_VERSION = 1;\nMARKETING_VERSION = 1.0;\n', '1.2.3'), 'CURRENT_PROJECT_VERSION = 1002003;\nMARKETING_VERSION = 1.2.3;\n');
  assert.throws(() => applyAndroidVersion('', '1.2.3'), /見つからない/);
  assert.throws(() => applyIosVersion('', '1.2.3'), /見つからない/);
});

for (const { path, apply } of NATIVE_VERSION_FILES) {
  test(`${path} の版が docs/specs/VERSION と同じ（違えば npm run cap:sync）`, { skip: skipUnless(path) }, () => {
    const current = read(path);
    assert.ok(apply(current, readSpecVersion()) === current, `版が docs/specs/VERSION の ${readSpecVersion()} とずれている`);
  });

  test(`${path} のアプリの ID が例のままでない`, { skip: skipUnless(path) }, () => {
    assert.doesNotMatch(read(path), /(applicationId\s*=?\s*"|PRODUCT_BUNDLE_IDENTIFIER = "?)com\.example\./);
  });
}

for (const directory of [ANDROID_RES, IOS_ASSETS]) {
  test(`${directory} のアイコンと起動画面が見本のままでない`, { skip: skipUnless(directory) }, () => {
    assert.ok(listPngs(directory).length > 0, '画像が1枚も無い');
    assert.deepEqual(listSampleImages(directory), []);
  });
}

test('App Store のアイコンは 1024 角で、透明を含まない', { skip: skipUnless(IOS_ICON) }, () => {
  const png = readFileSync(new URL(IOS_ICON, root));
  const [width, height, colorType] = [png.readUInt32BE(16), png.readUInt32BE(20), png[25]];
  assert.deepEqual([width, height], [1024, 1024]);
  assert.ok(colorType === 0 || colorType === 2, `透明を含む形式（PNG の色の種類 ${colorType}）`);
});

test('画面の HTML が、切り欠きの余白を受け取れる（viewport-fit=cover）', () => {
  const html = HTML_CANDIDATES.filter(exists);
  assert.ok(html.length > 0, `画面の HTML が見つからない。HTML_CANDIDATES に足す: ${fileURLToPath(root)}`);
  for (const path of html) assert.match(read(path), /<meta[^>]*name="viewport"[^>]*viewport-fit=cover/, path);
});
