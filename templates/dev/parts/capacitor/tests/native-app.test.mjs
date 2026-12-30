import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupNativeApp } from '../src/native-app.js';

function startInApp({ onBack = () => false, onPause = () => {}, onResume = () => {} }) {
  const listeners = {};
  const calls = [];
  const App = {
    addListener: (name, listener) => { listeners[name] = listener; },
    minimizeApp: () => { calls.push('minimize'); },
  };
  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: { App } };
  try {
    assert.equal(setupNativeApp({ onBack, onPause, onResume }), true);
  } finally {
    delete globalThis.Capacitor;
  }
  return { listeners, calls };
}

test('ブラウザでは何もしない', () => {
  assert.equal(setupNativeApp({ onBack: () => false, onPause() {}, onResume() {} }), false);
});

test('戻るボタンは、開いている画面があれば閉じるだけで、アプリは表に残る', () => {
  const { listeners, calls } = startInApp({ onBack: () => true });
  listeners.backButton();
  assert.deepEqual(calls, []);
});

test('戻るボタンは、閉じる画面が無ければアプリを裏へ回す', () => {
  const { listeners, calls } = startInApp({ onBack: () => false });
  listeners.backButton();
  assert.deepEqual(calls, ['minimize']);
});

test('裏に回ると onPause、表に戻ると onResume を呼ぶ', () => {
  const seen = [];
  const { listeners } = startInApp({ onPause: () => seen.push('pause'), onResume: () => seen.push('resume') });
  listeners.pause();
  listeners.resume();
  assert.deepEqual(seen, ['pause', 'resume']);
});

test('@capacitor/app を入れ忘れたアプリは、起動時に入れ方を知らせて止まる', () => {
  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: {} };
  try {
    assert.throws(() => setupNativeApp({ onBack: () => false, onPause() {}, onResume() {} }), /npm i @capacitor\/app/);
  } finally {
    delete globalThis.Capacitor;
  }
});
