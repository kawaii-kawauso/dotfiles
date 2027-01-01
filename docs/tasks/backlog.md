# Todo

## 進行中

### ゲーム開発skillの出典の裏取り
- [ ] #1 面白さの仕組み節の出典11件を論文本文で照合し、未確認の注記と出典9の結果を更新する（論文サイトへの通信許可が必要） → [.claude/skills/game-dev/references/design.md](../../.claude/skills/game-dev/references/design.md)

### ゲーム制作ワークフローの実地確認
- [ ] #2 レビューコマンドを試作1本に対して初見の実行者で試走し、指示の欠陥を直す → [.claude/commands/game-review.md](../../.claude/commands/game-review.md)
- [ ] #3 人が遊んで良いと判定した演出だけを、コードで描く演出の初期値として追記する（人の判定が前提） → [.claude/skills/game-dev/references/art-sound-ui.md](../../.claude/skills/game-dev/references/art-sound-ui.md)

### 公開できる状態のインストール導線
- [ ] #4 リンク先が同梱されていないskillのsymlink（yomiyasu・find-skills）と.trashを追跡から外す（手元の既存リンクが消えるので外す前に再導入手順を用意する） → [.gitignore](../../.gitignore)
- [ ] #5 install.ps1でもtoday-todo-viewerの起動コマンドを作る（Windowsネイティブでのclaude CLI起動を実機確認する） → [install.ps1](../../install.ps1)

### 複数プロジェクトの作業環境の整理
- [x] #6 用途別にクラウド環境を分け、各環境の許可ホストを用途の分だけにする → [docs/tasks/dev-env-plan.md](dev-env-plan.md)
- [x] #7 backlog の行IDを作業の起点と終点にするルールを CLAUDE.md に追加する → [docs/tasks/dev-env-plan.md](dev-env-plan.md)
- [ ] #8 全プロジェクトの止まりどころを毎朝1ページにまとめるスケジュール実行を作る（#6・#7 の後） → [docs/tasks/dev-env-plan.md](dev-env-plan.md)
- [ ] #9 各リポジトリを1コマンドで立ち上がるようにし、クラウドと手元のコンテナで共通化する（#6 の後） → [docs/tasks/dev-env-plan.md](dev-env-plan.md)
- [ ] #10 手元の平文の秘密ファイルをシークレット管理に集め、実行時だけ渡す（#9 の後、導入前に要確認） → [docs/tasks/dev-env-plan.md](dev-env-plan.md)

### 新規プロジェクトのテンプレート
- [x] #34 変更ディレクトリの名前から版番号を外し、版はリリース時に上げる決まりにする → [self-work/directry-rules/docs/changes/20261231-fix-change-dir-version/decisions.md](../../self-work/directry-rules/docs/changes/20261231-fix-change-dir-version/decisions.md)
- [x] #35 スマホアプリ（Capacitor）の初期セットを、開発テンプレートの部品として足す → [templates/dev/parts/capacitor/README.md](../../templates/dev/parts/capacitor/README.md)
- [x] #36 読めない保存データを上書きで消さない読み書きを、開発テンプレートの部品として足す → [templates/dev/parts/safe-save/README.md](../../templates/dev/parts/safe-save/README.md)
- [x] #37 テストの準備と、画面のはみ出し・色・訳の漏れの検査を、開発テンプレートの部品として足す → [templates/dev/parts/test-base/README.md](../../templates/dev/parts/test-base/README.md)
- [x] #38 下書きでは走らせない CI の設定と確認の流れを、開発テンプレートの部品として足す → [templates/dev/parts/ci/README.md](../../templates/dev/parts/ci/README.md)
- [x] #39 確認用と本番を分け、使いすぎを止めるサーバーのひな形を、開発テンプレートの部品として足す → [templates/dev/parts/worker-api/README.md](../../templates/dev/parts/worker-api/README.md)
- [x] #40 ボタン・入力・窓・知らせの部品を、開発テンプレートの部品として足す → [templates/dev/parts/ui-base/README.md](../../templates/dev/parts/ui-base/README.md)
- [x] #41 ストア公開の準備表と、説明文・画像の検査を、開発テンプレートの部品として足す → [templates/dev/parts/store-release/README.md](../../templates/dev/parts/store-release/README.md)

### UI/UXレビュースキルの精度向上
- [x] #11 起動できるアプリはaxe-core等で実測し機械判定項目を確定させる → [docs/tasks/uiux-review-brushup-plan.md](uiux-review-brushup-plan.md)
- [x] #12 出力前に根拠を入力へ再照合し、示せない指摘を要確認へ移す（#11 の後） → [docs/tasks/uiux-review-brushup-plan.md](uiux-review-brushup-plan.md)
- [ ] #13 深刻度に頻度と持続性を加え、発見と評定の段を分ける（#12 の後） → [docs/tasks/uiux-review-brushup-plan.md](uiux-review-brushup-plan.md)
- [ ] #14 評価の限界と複数画面の見方を出力・手順に明記する（#13 の後） → [docs/tasks/uiux-review-brushup-plan.md](uiux-review-brushup-plan.md)
- [ ] #15 EN 301 549・WCAG 3・DFA・Liquid Glassの記述を更新する（#14 の後） → [docs/tasks/uiux-review-brushup-plan.md](uiux-review-brushup-plan.md)
- [ ] #16 FTC・JIS・改善案指針を原文確認してから追記する（#15 の後・許可ホスト追加待ち） → [docs/tasks/uiux-review-brushup-plan.md](uiux-review-brushup-plan.md)
- [x] #19 視線の流れ（F型・Z型）のチェック項目と根拠を追加する → [.claude/skills/uiux-review/references/uiux-heuristics.md](../../.claude/skills/uiux-review/references/uiux-heuristics.md)
- [x] #22 公式のdesignプラグイン4スキル（design-critique・accessibility-review・design-system・ux-copy）にあってuiux-reviewに無い観点を取り込む → [.claude/skills/uiux-review/SKILL.md](../../.claude/skills/uiux-review/SKILL.md)
- [x] #28 法則・思考・流れ・状態・信頼の50語のうちチェックリストに無い観点を足し、用語からidを引く早見表を置く → [.claude/skills/uiux-review/references/uiux-heuristics.md](../../.claude/skills/uiux-review/references/uiux-heuristics.md)
- [x] #30 AIっぽいUIを避けるチェックリストのうち、チェックリストに無い観点を足す → [.claude/skills/uiux-review/references/uiux-heuristics.md](../../.claude/skills/uiux-review/references/uiux-heuristics.md)
- [x] #42 操作と流れのアンチパターン14項目を出典つきで足し、重なる項目を補う → [.claude/skills/uiux-review/references/uiux-heuristics.md](../../.claude/skills/uiux-review/references/uiux-heuristics.md)
- [x] #43 情報デザインの原則（余白・整列・グループ・配色・文字・図表）を名古屋大学の資料から取り込み、重なる項目を補う → [.claude/skills/uiux-review/references/uiux-heuristics.md](../../.claude/skills/uiux-review/references/uiux-heuristics.md)
- [x] #44 画面の動き（目的・長さ・途中の操作・向き・カクつき）をEmil Kowalskiのスキル集から出典を確かめて取り込み、重なる項目を補う → [.claude/skills/uiux-review/references/uiux-heuristics.md](../../.claude/skills/uiux-review/references/uiux-heuristics.md)
- [ ] #23 手順書の食い違い4点を直す（WALK-*のrequiresにcodeが無い、runtimeが無いときの書き方が無い、codeで代替したときの確信度がinferred以上で確定も許す、深刻度の±1補正が任意か必須か読めない） → [.claude/skills/uiux-review/references/uiux-checklist.yaml](../../.claude/skills/uiux-review/references/uiux-checklist.yaml)

### ハーネス設定の不要物の整理
- [x] #23 使われないskill・command・設定行と、存在しない参照や経緯の記述を消す → [.claude/](../../.claude/)

### リモートブランチの整理
- [ ] #17 マージ済みのリモートブランチ40本を手元から削除し、head branchの自動削除を有効にする（クラウドからは削除不可） → [docs/tasks/branch-cleanup.md](branch-cleanup.md)
- [ ] #18 mainと共通祖先が無い旧履歴ブランチ11本の中身がmainにあるか確かめ、削除か載せ直しを決める → [docs/tasks/branch-cleanup.md](branch-cleanup.md)

### claude.aiでのスキル利用
- [x] #20 手元PCに依存しないスキル20本をclaude.ai用プラグインとして載せる → [.claude-plugin/plugin.json](../../.claude-plugin/plugin.json)
- [x] #21 claude.aiのプラグイン画面でdotfilesを追加し、チャットでdotfilesプラグインのスキル一覧を聞いてplugin.jsonの20本だけ出るか確かめる → [README.md](../../README.md)

### 常時読み込まれる CLAUDE.md の整理
- [x] #22 CLAUDE.md を公式ベストプラクティスに照らし、既定の振る舞いと重なるルールや矛盾を削る → [.claude/CLAUDE.md](../../.claude/CLAUDE.md)

### ルールの機械的な強制
- [x] #24 .envの読み込みとsudoをdenyルールで止め、業務語チェックをpre-commitフックにしてCLAUDE.mdから手順を消す → [scripts/merge_claude_settings.py](../../scripts/merge_claude_settings.py)
- [x] #25 業務語一覧の正規表現が壊れているとき、pre-commitフックが素通りせず止まるようにする → [.githooks/pre-commit](../../.githooks/pre-commit)

### アーティファクトを毎回同じ型で作る仕組み
- [x] #26 計画・判断待ちのページを毎回同じテンプレートから作り、不満が出たらテンプレートも直すskillを追加する → [.claude/skills/artifact-page/SKILL.md](../../.claude/skills/artifact-page/SKILL.md)
- [x] #29 artifact-pageで、載せる物と問いをテンプレートを埋める前に決め、公開前に中身とuiux-reviewを確かめる手順に直す → [.claude/skills/artifact-page/SKILL.md](../../.claude/skills/artifact-page/SKILL.md)
- [ ] #27 【ユーザーが操作】claude.aiで会話の横に見本ページ（https://claude.ai/artifact/J8UGxvpbTqzXNKX62Y6DJ5 、room宣言済み）を開き、「この選び方を送る」を押して、選択文がチャット欄に入るか「Claudeに渡した」と出れば完了。ボタンが出ない・送れないときは、ページに出た理由の文をチャットでClaudeに伝える（直し方はSKILL.mdの「送るボタンが出ないとき」） → [.claude/skills/artifact-page/SKILL.md](../../.claude/skills/artifact-page/SKILL.md)

### コードレビューのリポジトリ固有ルール照合
- [x] #31 合図の照合コマンドの見逃しと誤ヒットを直し、評価ケースを1件追加する → [.claude/skills/code-review-checklist/references/repo-rules.md](../../.claude/skills/code-review-checklist/references/repo-rules.md)

### 他の開発者のスキルの取り込み
- [x] #32 繰り返す間違いを防ぐskillと、差分の外の影響を調べるskillをpstackから日本語にして取り込む → [.claude/skills/correct/SKILL.md](../../.claude/skills/correct/SKILL.md)

### 繰り返した作業とミスの書き出し
- [x] #33 PR本文の1行から2回やった作業と2回踏んだミスを数え、テンプレートの部品候補として書き出すskillを追加する → [.claude/skills/repeat-log/SKILL.md](../../.claude/skills/repeat-log/SKILL.md)

## 完了（archives/へ移動済み）
