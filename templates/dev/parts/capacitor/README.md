# スマホアプリ（Capacitor）の初期セット

ウェブの画面を Capacitor で Android・iPhone のアプリにするときに、最初に入れておく物。
引っ越し先に、鍵・照明・火災報知器を先に付けておくのと同じで、住み始めてから困る所だけを先に埋める。

| 物 | 防ぐこと |
|---|---|
| `scripts/sync-native-version.mjs` | 版が 1.0・ビルド番号が 1 のまま残り、2回目からストアに上げられない |
| `src/native-app.js` | Android の戻るボタンで画面が閉じない。裏に回ったまま終了され、途中の状態が消える |
| `src/safe-area.css` | 時計の帯・切り欠き・下の操作バーに、ボタンが重なる |
| `tests/native-release.test.mjs` | 見本のアイコン・起動画面・アプリの ID のまま、ストアに出す |

## 入れ方

`docs/specs/VERSION` があるプロジェクトの直下で流す（無ければ先に `/init-spec`）。
Capacitor の部品は依存の追加になるので、入れる前にユーザーに確かめる。

1. ファイルをコピーする。同じ名前のファイルがあれば上書きしない

   ```bash
   T=$HOME/projects/_templates/dev/parts/capacitor
   mkdir -p scripts src tests
   cp -n "$T"/scripts/* scripts/; cp -n "$T"/src/* src/; cp -n "$T"/tests/* tests/
   ```

2. Capacitor を入れる。`<...>` は置き換える。アプリの ID は、ストアに出した後は変えられない

   ```bash
   npm i @capacitor/core @capacitor/app @capacitor/android @capacitor/ios
   npm i -D @capacitor/cli
   npx cap init "<アプリの名前>" "<アプリの ID>" --web-dir "<ビルド結果の置き場所>"
   npx cap add android
   npx cap add ios
   ```

   Capacitor 9 の `cap` コマンドは Node.js 24 以上が要る。

3. `package.json` の `scripts` に足す。`cap sync` だけを直に流すと版がそろわないので、いつもこちらを使う

   ```json
   "cap:sync": "npm run build && node scripts/sync-native-version.mjs && cap sync"
   ```

4. 画面の HTML の `viewport` に `viewport-fit=cover` を足し、`safe-area.css` を読み込む。一番外の枠に `safe-frame`、`position: fixed` の部品に `safe-fixed-top`・`safe-fixed-bottom` を付ける

5. 起動時に1回呼ぶ

   ```js
   import { setupNativeApp } from './native-app.js';
   setupNativeApp({ onBack: closeTopScreen, onPause: save, onResume: resume });
   ```

   `closeTopScreen` は、開いている画面を閉じたら `true`、閉じる物が無ければ `false` を返す。

6. `npm run cap:sync` の後に `node --test tests/*.test.mjs` を流す。アイコンと起動画面を自分の絵に替えるまで落ちるので、Capacitor を入れるのと同じ PR で替える（仮の絵でよい）

## 版とビルド番号

版 `X.Y.Z` から、ビルド番号 `X×1000000 + Y×1000 + Z` を作る（`1.2.3` は `1002003`）。

- `docs/specs/VERSION` だけを上げる。上げた後に `npm run cap:sync` を流さないと、テストが落ちる
- 同じ版ではストアに上げ直せない。審査で直して出し直すときも、版の3つ目の数を上げる
- すでにストアに出したアプリに入れるときは、今のビルド番号より大きくなる版から始める

## この中に無い物

署名の鍵、ストアの説明文と画像、通知、課金。署名の鍵はリポジトリに入れない。
