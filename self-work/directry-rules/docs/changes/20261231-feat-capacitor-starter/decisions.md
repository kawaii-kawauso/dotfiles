# Decisions: feat-capacitor-starter

書き方の規約（D-xx）は `$HOME/projects/self-work/document-rules/decisions-authoring.md` を参照。

## 論点一覧

| # | 論点 | 選択肢 | 決定 | 決めた人 | 根拠の出典（確認日） |
|---|---|---|---|---|---|
| Q1 | 置き場所 | (a) `templates/dev/parts/capacitor/` / (b) `templates/dev/` の直下 / (c) skill | (a) | Claude | `/init-spec` がコピーする範囲（2026-12-31） |
| Q2 | 版の書き込み方 | (a) 1つのスクリプトが Android と iOS の両方に書く / (b) Android は Gradle がビルドのたびに読み、iOS だけスクリプトが書く | (a) | Claude | 運用中のアプリの実装（2026-12-31） |
| Q3 | 見本の画像の見分け方 | (a) 見本の md5 の一覧と比べる / (b) 入っている Capacitor の CLI から見本を取り出して比べる | (a) | Claude | CLI 8.6.2 と 9.2.1 の見本を比べた結果（2026-12-31） |
| Q4 | 余白の取り方 | (a) CSS の `env(safe-area-inset-*)` / (b) StatusBar の部品で重ね方を決める | (a) | Claude | Capacitor 9.2.1 の `SystemBars` の実装と型の説明（2026-12-31） |

## 詳細

### Q1: 置き場所

- 決定理由: スマホアプリを作らないプロジェクトにはコピーされず、要るときだけ足せる。(b) は全プロジェクトに入る。

### Q2: 版の書き込み方

- 背景: (b) は同じ計算式を Gradle と JavaScript の2か所に持つ。
- 決定理由: 計算式が1か所で済む。
- 結果: VERSION を上げてスクリプトを流し忘れると番号が古いまま残る。テストが VERSION との違いで落ちるので、出す前に気づける。

### Q3: 見本の画像の見分け方

- 決定理由: 依存を入れる前でもテストが動く。2つの版で見本は同じ物だった。
- 結果: Capacitor が見本の絵を変えると、新しい見本は見逃す。大きな版を上げるときに一覧を作り直す。

### Q4: 余白の取り方

- 決定理由: Capacitor 9 は `viewport-fit=cover` があれば標準で余白を渡すので、部品を足さずに済む。ブラウザでも同じ CSS が使える。
- 結果: `viewport-fit=cover` を忘れると余白が 0 になる。テストで確かめる。

## 承認状況

- [ ] 承認済み（Q1〜Q4 は Claude が推奨案で決めた。戻すときはこの変更のPRを revert する）
