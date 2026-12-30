// 画面の文は t('日本語の文') で包み、訳を locales/en.js に置く。日本語の文がそのまま鍵になる。
import { EN } from './locales/en.js';

const DICTIONARIES = { ja: {}, en: EN };
let language = 'ja';

/** 選んだ言語が無ければ、端末の言語が日本語のときだけ日本語にする */
export function resolveLanguage(chosen, deviceLanguage) {
  if (Object.hasOwn(DICTIONARIES, chosen ?? '')) return chosen;
  return /^ja\b/.test(deviceLanguage ?? '') ? 'ja' : 'en';
}

export function setLanguage(next) {
  language = next;
}

/** {名前} の所に values の値を入れる。訳が無い文は日本語のまま出す */
export function t(text, values = {}) {
  const translated = Object.hasOwn(DICTIONARIES[language], text) ? DICTIONARIES[language][text] : text;
  return translated.replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(values, name) ? String(values[name]) : whole));
}
