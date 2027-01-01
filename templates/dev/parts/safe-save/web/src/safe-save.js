// 端末の中（localStorage）への保存。読めないデータや新しい版のデータを、上書きで消さない。

function findNonFiniteNumber(value, path = '') {
  if (typeof value === 'number') return Number.isFinite(value) ? null : path || '(全体)'; // i18n-ignore: 開発者向け
  if (value === null || typeof value !== 'object') return null;
  for (const [name, child] of Object.entries(value)) {
    const found = findNonFiniteNumber(child, path ? `${path}.${name}` : name);
    if (found) return found;
  }
  return null;
}

/**
 * @param {object} options
 * @param {string} options.key 保存する名前。1つの保存は1つの名前にまとめる（分けると、途中で閉じたとき片方だけ新しくなる）
 * @param {number} options.schema 保存の形の番号。前の版で読めない形に変えたら1つ上げる
 * @param {(data: any, fromSchema: number) => any} [options.migrate] 古い形を今の形に直す
 * @param {(data: any) => boolean} options.isValid 今の形として使えるか
 * @param {Storage} [options.storage]
 * @param {() => string} [options.now] 退避した物の名前に付ける日時
 */
export function createSafeSave({ key, schema, migrate = (data) => data, isValid, storage = globalThis.localStorage, now = () => new Date().toISOString() }) {
  const quarantinePrefix = `${key}.unreadable-`;
  // 読む前に書くと、読めないデータに気づかず上書きするので、read が済むまで書かせない
  let refusal = 'not-read';

  function listQuarantined() {
    try {
      return Array.from({ length: storage.length }, (_, i) => storage.key(i))
        .filter((name) => name?.startsWith(quarantinePrefix))
        .sort()
        .map((name) => ({ name, raw: storage.getItem(name) }));
    } catch {
      return [];
    }
  }

  function quarantine(raw) {
    if (listQuarantined().some((kept) => kept.raw === raw)) return true;
    try {
      storage.setItem(quarantinePrefix + now(), raw);
      return true;
    } catch {
      return false;
    }
  }

  function parse(raw) {
    const saved = JSON.parse(raw);
    if (!Number.isInteger(saved?.schema)) throw new Error('保存の形の番号が無い'); // i18n-ignore: 開発者向け
    if (saved.schema > schema) return { status: 'newer', data: null };
    const data = saved.schema === schema ? saved.data : migrate(saved.data, saved.schema);
    if (!isValid(data)) throw new Error('今の形として使えない'); // i18n-ignore: 開発者向け
    return { status: 'ok', data };
  }

  /**
   * 起動時に1回呼ぶ。
   * - empty: まだ保存が無い
   * - ok: data を使う
   * - unreadable: 読めなかった。元の文字列は退避した。知らせてから新しく始める
   * - newer: 新しい版のアプリの保存。再読み込みか更新を促す。write は断る
   * - unavailable: 端末が保存を許していない（プライベートブラウズなど）
   * unreadable で退避もできなかったときは、元を残すため write を断る（isWritable が false）
   */
  function read() {
    let raw;
    try {
      raw = storage.getItem(key);
    } catch {
      refusal = 'unavailable';
      return { status: 'unavailable', data: null, isWritable: false };
    }
    let result;
    if (raw === null) {
      result = { status: 'empty', data: null };
    } else {
      try {
        result = parse(raw);
      } catch {
        result = { status: 'unreadable', data: null };
      }
    }
    refusal = null;
    if (result.status === 'newer') refusal = 'newer';
    if (result.status === 'unreadable' && !quarantine(raw)) refusal = 'not-quarantined';
    return { ...result, isWritable: refusal === null };
  }

  /**
   * 書けなかったら { ok: false, reason } を返す。前の保存はそのまま残る。
   * 呼び出し側は、ok が false のとき必ず画面で知らせる。
   */
  function write(data) {
    if (refusal) return { ok: false, reason: refusal };
    // JSON にすると NaN と Infinity は黙って null になるので、書く前に止める
    const brokenPath = findNonFiniteNumber(data);
    if (brokenPath) return { ok: false, reason: 'invalid', detail: `数でない値: ${brokenPath}` }; // i18n-ignore: 開発者向け
    if (!isValid(data)) return { ok: false, reason: 'invalid', detail: '今の形として使えない' }; // i18n-ignore: 開発者向け
    try {
      storage.setItem(key, JSON.stringify({ schema, data }));
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: 'storage-failed', detail: String(error) };
    }
  }

  return { read, write, listQuarantined };
}
