// アプリの版とビルド番号を docs/specs/VERSION にそろえる。使い方は npm run cap:sync（README.md）。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const VERSION_FILE = 'docs/specs/VERSION';
// Google Play が受け付ける versionCode の上限
const MAX_BUILD_NUMBER = 2100000000;

export function toBuildNumber(version) {
  const matched = /^(\d+)\.(\d{1,3})\.(\d{1,3})$/.exec(version);
  if (!matched) throw new Error(`版は 1.2.3 の形で、2つ目と3つ目は999までにする: ${version}`);
  const [major, minor, patch] = matched.slice(1).map(Number);
  const buildNumber = major * 1000000 + minor * 1000 + patch;
  if (buildNumber < 1 || buildNumber > MAX_BUILD_NUMBER) throw new Error(`ストアが受け付けないビルド番号になる: ${version} → ${buildNumber}`);
  return buildNumber;
}

// 書き換える行が無いまま成功すると、古い番号でストアに出してから気づくことになるので止める
function replaceEvery(text, pattern, replacement) {
  if (!text.match(pattern)) throw new Error(`書き換える行が見つからない: ${pattern}`);
  return text.replace(pattern, replacement);
}

export function applyAndroidVersion(gradle, version) {
  const withCode = replaceEvery(gradle, /^(\s*versionCode\s*=?\s*)\d+/gm, `$1${toBuildNumber(version)}`);
  return replaceEvery(withCode, /^(\s*versionName\s*=?\s*)"[^"]*"/gm, `$1"${version}"`);
}

export function applyIosVersion(pbxproj, version) {
  const withNumber = replaceEvery(pbxproj, /CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${toBuildNumber(version)};`);
  return replaceEvery(withNumber, /MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`);
}

export const NATIVE_VERSION_FILES = [
  { path: 'android/app/build.gradle', apply: applyAndroidVersion },
  { path: 'ios/App/App.xcodeproj/project.pbxproj', apply: applyIosVersion },
];

export function readSpecVersion() {
  return readFileSync(new URL(VERSION_FILE, ROOT), 'utf8').trim();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = readSpecVersion();
  const targets = NATIVE_VERSION_FILES.filter(({ path }) => existsSync(new URL(path, ROOT)));
  if (targets.length === 0) throw new Error('android/ も ios/ も無い。先に npx cap add android か npx cap add ios を流す');
  for (const { path, apply } of targets) {
    const file = new URL(path, ROOT);
    writeFileSync(file, apply(readFileSync(file, 'utf8'), version));
    console.log(`${path}: 版 ${version}、ビルド番号 ${toBuildNumber(version)}`);
  }
}
