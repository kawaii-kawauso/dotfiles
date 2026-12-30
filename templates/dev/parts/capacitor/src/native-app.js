// アプリの中でだけ動かす処理。ブラウザでは何もしない。
// @capacitor/* を import しない。import すると、まとめる道具を使わないウェブ版が動かなくなる。

export function isNativeApp() {
  return Boolean(globalThis.Capacitor?.isNativePlatform?.());
}

function findNativePlugin(name) {
  return isNativeApp() ? (globalThis.Capacitor.Plugins?.[name] ?? null) : null;
}

/**
 * 起動時に1回呼ぶ。
 * @param {object} handlers
 * @param {() => boolean} handlers.onBack Android の戻るボタン。開いている画面を閉じたら true、閉じる物が無ければ false を返す
 * @param {() => void} handlers.onPause 裏に回る直前。ここで保存する（このまま端末に終了されることがある）
 * @param {() => void} handlers.onResume 表に戻ったとき
 * @returns {boolean} アプリの中で受け取りを始めたら true
 */
export function setupNativeApp({ onBack, onPause, onResume }) {
  if (!isNativeApp()) return false;
  const app = findNativePlugin('App');
  if (!app) throw new Error('@capacitor/app が入っていない。npm i @capacitor/app の後に npm run cap:sync を流す'); // i18n-ignore: 開発者向け
  app.addListener('backButton', () => {
    // 終了（exitApp）にすると途中の状態が消えるので、裏へ回すだけにする
    if (!onBack()) app.minimizeApp();
  });
  app.addListener('pause', onPause);
  app.addListener('resume', onResume);
  return true;
}
