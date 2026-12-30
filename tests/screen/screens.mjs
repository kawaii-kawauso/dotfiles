// 画面の一覧。プロジェクトに合わせて書き換える。画面を足したら、ここにも足す。

/** 配信するフォルダ（index.html がある所） */
export const SITE_DIRECTORY = 'src';

/** 小さい端末と、よくある大きさ */
export const SIZES = [{ width: 320, height: 568 }, { width: 390, height: 844 }];

/** 画面に出す言語。訳すと長くなる言語を必ず入れる */
export const LANGUAGES = ['ja', 'en'];

/** 画面の中の「今」。実際の日付で結果が変わらないようにする */
export const NOW = new Date('2026-01-31T12:00:00+09:00');

/**
 * open は、page を開いた直後の状態から、その画面が見えるまで進める。
 * 目印は文言でなく data-screen などの固定の名前にする（文言を直すたびに動かなくなるため）。
 */
export const SCREENS = [
  { name: 'ホーム', open: (page) => page.locator('[data-screen="home"]').waitFor() },
];
