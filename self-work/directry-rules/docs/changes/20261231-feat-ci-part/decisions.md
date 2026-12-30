# Decisions: feat-ci-part

書き方の規約（D-xx）は `$HOME/projects/self-work/document-rules/decisions-authoring.md` を参照。

## 論点一覧

| # | 論点 | 選択肢 | 決定 | 決めた人 | 根拠の出典（確認日） |
|---|---|---|---|---|---|
| Q1 | CI を走らせる時 | (a) ready の PR だけ / (b) すべての push | (a) | Claude | 運用中のアプリで、無料枠を月の途中で使い切った記録（2026-12-31） |
| Q2 | main に入った後の CI | (a) 走らせない / (b) main への push でも走らせる | (a) | Claude | 同上。1人での開発が前提（2026-12-31） |
| Q3 | iPhone・Android の組み立て | (a) 決まりだけ書く / (b) ワークフローも置く | (a) | Claude | 署名の鍵と SDK の版がプロジェクトごとに違う（2026-12-31） |

## 詳細

### Q2: main に入った後の CI

- 結果: 別々の PR では通っても、合わせると壊れる変更を見逃すことがある。`workflow_dispatch` で main を手動で確かめられる。

## 承認状況

- [x] main への取り込みは john が承認（2026-12-31、残りの部品をまとめて許可）。Q1〜Q3 は Claude が推奨案で決めた
