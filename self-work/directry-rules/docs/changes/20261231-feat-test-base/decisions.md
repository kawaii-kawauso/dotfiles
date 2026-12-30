# Decisions: feat-test-base

書き方の規約（D-xx）は `$HOME/projects/self-work/document-rules/decisions-authoring.md` を参照。

## 論点一覧

| # | 論点 | 選択肢 | 決定 | 決めた人 | 根拠の出典（確認日） |
|---|---|---|---|---|---|
| Q1 | 準備を走らせる時 | (a) `npm test` の直前（`pretest`） / (b) SessionStart フック / (c) 環境のセットアップスクリプト | (a)、(b) は任意 | Claude | Claude Code の公式文書 Projects・Cloud environments（2026-12-31） |
| Q2 | ブラウザが見つからないとき | (a) 先に入っている Chromium を使い、無ければ入れる / (b) 毎回 playwright の版に合う物を入れる | (a) | Claude | クラウドの作業環境での実行（2026-12-31） |
| Q3 | 色の検査 | (a) axe-core / (b) 自前で計算 | (a) | Claude | backlog #11 で axe-core を実測に使うと決めている（2026-12-31） |
| Q4 | 画面の検査の部品 | (a) `playwright` と `node:test` / (b) `@playwright/test` | (a) | Claude | 単体テストと同じ `npm test` で流せる（2026-12-31） |

## 詳細

### Q1: 準備を走らせる時

- 背景: 依存やブラウザが無いためにテストや確認を飛ばした記録が、2つのアプリのPRに48件あった。
- 決定理由: (b) はプロジェクトのスレッドと、複数のリポジトリを付けたセッションでは読まれない。(c) は環境ごとの設定で、リポジトリに残らない。(a) はテストを呼べば必ず走る。
- 結果: `node --test` を直に呼ぶと準備は走らない。指示ファイルに `npm test` で流すと書く。

### Q2: ブラウザが見つからないとき

- 背景: クラウドの作業環境には Chromium が入っているが、playwright 1.66.1 は別の版の場所を探し、「無い」と判断した。
- 結果: playwright の版と違う版の Chromium で動くことがある。

## 承認状況

- [x] main への取り込みは john が承認（2026-12-31、残りの部品をまとめて許可）。Q1〜Q4 は Claude が推奨案で決めた
