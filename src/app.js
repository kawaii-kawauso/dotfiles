import { resolveLanguage, setLanguage, t } from './i18n.js';
setLanguage(resolveLanguage(null, navigator.language));
document.querySelector('#h').textContent = t('一覧');
document.querySelector('#d').textContent = new Date().toDateString();
document.querySelector('#b').textContent = t('{count}件を保存', { count: 3 }); // 注釈の日本語
