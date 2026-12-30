# Decisions: feat-ui-base

書き方の規約（D-xx）は `$HOME/projects/self-work/document-rules/decisions-authoring.md` を参照。

## 論点一覧

| # | 論点 | 選択肢 | 決定 | 決めた人 | 根拠の出典（確認日） |
|---|---|---|---|---|---|
| Q1 | 作り方 | (a) 素の CSS と JavaScript / (b) React の部品 | (a) | Claude | 運用中のアプリは、素の JavaScript と React に分かれている。CSS の変数はどちらでも使える（2026-12-31） |
| Q2 | 窓の作り | (a) ブラウザの `<dialog>` / (b) `div` と自前の処理 | (a) | Claude | 焦点の閉じ込めと Esc をブラウザが受け持つ（2026-12-31、Chromium で確認） |
| Q3 | 見た目の個性 | (a) 仮の色だけ置き、作る物ごとに決め直す / (b) 共通の見た目に決める | (a) | Claude | どのアプリも同じ見た目になるのを避けるため（2026-12-31） |
| Q4 | 消す操作 | (a) 戻せる物は確かめずに「元に戻す」を出す / (b) いつも確かめる | (a) | Claude | `uiux-review` skill の「確認より取り消し」（2026-12-31） |

## 承認状況

- [x] main への取り込みは john が承認（2026-12-31、残りの部品をまとめて許可）。Q1〜Q4 は Claude が推奨案で決めた
