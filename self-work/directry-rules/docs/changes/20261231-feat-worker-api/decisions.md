# Decisions: feat-worker-api

書き方の規約（D-xx）は `$HOME/projects/self-work/document-rules/decisions-authoring.md` を参照。

## 論点一覧

| # | 論点 | 選択肢 | 決定 | 決めた人 | 根拠の出典（確認日） |
|---|---|---|---|---|---|
| Q1 | 道具 | (a) `wrangler` / (b) `cf` | (a) | Claude | `cf` が使う `cloudflare.config.ts` は公開ベータ（Cloudflare 公式文書、2026-12-31 確認） |
| Q2 | 何も付けない deploy の行き先 | (a) 確認用 / (b) 本番 | (a) | Claude | 付け忘れたときに本番を変えないため（2026-12-31） |
| Q3 | テストのデータベース | (a) wrangler の手元の D1 / (b) `node:sqlite` で作った代わり | (a) | Claude | 代わりの物は、本物と動きがずれても気づけない（2026-12-31） |
| Q4 | IPv6 の回線の単位 | (a) /56 / (b) /64 | (a) | Claude | 運用中のアプリ2つで単位が分かれていた。(b) は1つの契約で上限を何重にも使える（2026-12-31） |
| Q5 | 上限に達した・設定が読めないとき | (a) 断る / (b) 通す | (a) | Claude | 使いすぎは戻せないため（2026-12-31） |

## 詳細

### Q1: 道具

- 背景: wrangler 4.177.0 は、実行のたびに `cf` への移行を勧める。
- 結果: `cloudflare.config.ts` が正式版になったら見直す。

## 承認状況

- [x] main への取り込みは john が承認（2026-12-31、残りの部品をまとめて許可）。Q1〜Q5 は Claude が推奨案で決めた
