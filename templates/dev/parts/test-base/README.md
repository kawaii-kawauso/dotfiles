# テストの土台

「依存やブラウザが無くてテストを飛ばした」を起こさないための準備と、画面と訳の検査。
料理の前に必ず手を洗う流しを台所の入口に置くのと同じで、テストを呼べば準備が先に済む。

| 物 | 見つけること |
|---|---|
| `scripts/setup.mjs` | 依存とブラウザが無ければ入れる。そろっていれば1秒かからない。用意できなければ失敗で止まる |
| `tests/screen/` | 画面の横へのはみ出し、文字の欠け、隠れて押せないボタン、薄い文字、画面の例外。言語と画面の大きさの組み合わせで全部見る |
| `src/i18n.js`・`tests/i18n.test.mjs` | `t()` で包み忘れた日本語、訳の漏れ、使っていない訳、`{名前}` の食い違い |

まとめる道具を使わないウェブ（素の JavaScript）を前提にしている。React などでは、`SITE_DIRECTORY` をビルド結果のフォルダにする。
訳の検査は `t('…')` の形だけを見る。JSX の中に直に書いた日本語は、包み忘れとして落ちる。

## 入れ方

依存（`playwright`・`axe-core`）の追加になるので、入れる前にユーザーに確かめる。1つの言語しか出さないなら、`src/i18n.js`・`src/locales`・`tests/i18n.test.mjs` は入れない。

1. プロジェクトの直下でコピーする

   ```bash
   T=$HOME/projects/_templates/dev/parts/test-base
   mkdir -p scripts src tests
   cp -Rn "$T"/scripts/. scripts/; cp -Rn "$T"/src/. src/; cp -Rn "$T"/tests/. tests/
   npm i -D playwright axe-core
   ```

2. `package.json` の `scripts` に足す。`pretest` は `npm test` の前に npm が必ず流す

   ```json
   "setup": "node scripts/setup.mjs",
   "pretest": "node scripts/setup.mjs",
   "test": "node --test \"tests/**/*.test.mjs\""
   ```

3. `tests/screen/screens.mjs` に、画面の一覧と大きさ・言語を書く

4. エージェント向けの指示ファイル（`CLAUDE.md` か `AGENTS.md`）に足す

   ```markdown
   - テストは `npm test` で流す。依存とブラウザの準備も一緒に済む。準備に失敗したら確認を飛ばさず、失敗の内容を報告する
   - 失敗しているテストを残したままマージしない。この環境に無い物が要るテストは、`skip` に理由を書く
   ```

## 始めに自動で走らせたいとき

作業を始めた時点で準備を済ませたいなら、`.claude/settings.json` に足す。

```json
{
  "hooks": {
    "SessionStart": [
      { "matcher": "startup|resume", "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR\"/scripts/setup.mjs" }] }
    ]
  }
}
```

これだけに頼らない。Claude Code のプロジェクトのスレッドと、複数のリポジトリを付けたクラウドのセッションは、リポジトリのフックを読まない（[プロジェクト](https://code.claude.com/docs/en/claude-projects)、[クラウド環境](https://code.claude.com/docs/en/cloud-environments)）。`pretest` はどこでも走る。

## 日付で結果が変わるテストを作らない

- 画面: `screens.mjs` の `NOW` が、画面の中の `Date` を決まった日時から始める
- 画面の無いテスト: 今の日時を引数で受け取る関数にする。できなければ `node:test` の `mock.timers.enable({ apis: ['Date'], now })` を使う

## 見つけられないこと

- 部品どうしの重なりのうち、押せる部品の中心が隠れない物
- 絵や動画の上の文字の読みにくさ（axe-core が判定できない物は、報告に出ない）
- `screens.mjs` に書いていない画面
