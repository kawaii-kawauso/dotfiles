# dotfiles

設定ファイルたち（wezterm, yazi, Claude Code の commands/skills/CLAUDE.md）。

## Claude Code 設定の共有

`.claude/commands`, `.claude/skills`, `.claude/CLAUDE.md` の3つを
このリポジトリで管理し、実際に使う `~/.claude` からシンボリックリンクします
（`.gitignore` でもこの3つだけが共有対象として許可されています）。

```
このリポジトリ (.claude/{commands,skills,CLAUDE.md})
        ▲
        │ symlink
        │
~/.claude/{commands,skills,CLAUDE.md}  ← Claude Code はここを読みにいく
```

編集はどちらから触っても実体は同じなので、`git add` / `commit` / `push` すれば
変更がそのまま履歴として残ります。`~/.claude` の他のファイル
（`settings.json`, `sessions/` など）はリンク対象外で、環境ごとのローカル設定のままです。

### 共有する範囲 — 業務ドメインを混入させない

このリポジトリは push すると内容が履歴に残ります。履歴からの除去は force-push を伴い高コストなので、
**業務ドメインを含むものは最初から置かない**という方針をとります。

skill / command は出自と内容によって4つに分類し、このリポジトリで管理するのは
**1. 自作の汎用 skill / command** のみです。

| 分類 | 例 | 置き場所 |
| --- | --- | --- |
| 1. 自作の汎用 skill / command | 自分で書いたワークフロー。業務語を含まない | このリポジトリ（`.claude/skills/`, `.claude/commands/`） |
| 2. 他人の skill | skills CLI等で入れるもの | skills CLI側の管理に任せる（ここに置かない） |
| 3. 業務横断の業務ルール | 複数案件に共通する運用ルール | `~/.claude/local/`（symlink 対象外・git 管理外） |
| 4. 案件固有のルール | 特定プロジェクトの規約・ワークフロー | そのプロジェクトのrepo側（`.claude/`） |

例外として、再配布が許可されたライセンスの他人の skill は、出典とライセンスを「外部由来の skill」節に明記したうえでここに置く。

```
~/.claude/
├── CLAUDE.md   ─┐
├── commands/    ├─ symlink → このリポジトリ（共有される）
├── skills/     ─┘
└── local/       ← symlink なし・git 管理外（業務ドメインはここ）
```

#### 業務ドメインの判定基準

次のいずれかを含むなら業務ドメインです。分類1（このリポジトリ）に書いてはいけません。

1. **固有名** — 顧客名・案件名・プロダクト名・リポジトリ名
2. **業務データ構造** — テーブル名・カラム名・APIのフィールド名・ID体系
3. **業務ルール / 運用文言** — 承認フロー、レコードに残す定型文言、締め日、金額やポイントの扱い
4. **環境・接続先** — ホスト名、サーバー、エンドポイント、環境名、認証情報
5. **組織固有の固有名詞** — 部署名、担当者名、社内システム名、Slackチャンネル、チケット番号

**判定テスト: その固有名詞を `<placeholder>` に置き換えたとき、記述の価値が失われるか？**

- 失われない → 分類1に置く。ただし固有名詞は placeholder のまま書く
- 失われる（固有名詞そのものが情報の本体） → 分類3か4に下げる

#### 業務層の参照のしかた

汎用側（分類1）から業務側（分類3・4）へは、**任意参照**だけを書きます。
「あれば読む・なければ黙って続行」にすることで、業務層が無い環境でも壊れません。

skill / command 側にはこう書きます:

```markdown
## 業務ドメイン参照

このコマンド自体には案件固有のルールを書かない。実行時に以下を確認し、
**存在すれば読み込んで本フローに上書き適用する。存在しなければ黙って続行する。**

1. `~/.claude/local/<領域>/RULES.md` — 領域横断の業務ルール
2. 対象リポジトリの `.claude/` 配下 — その案件固有のルール
```

実例は `.claude/commands/init-ops-work.md` の「業務ドメイン参照」節です。

## セットアップ方法

### WSL / Linux / macOS（`install.sh`）

前提: `git` と `bash` が使えること。追加の権限設定は不要です。

```bash
git clone https://github.com/kawaii-kawauso/dotfiles.git ~/dotfiles   # クローン先はどこでもよい
cd ~/dotfiles
./install.sh
```

更新するときは、クローン先で `git pull` してから `./install.sh` を再実行する。クローン先を忘れたら `readlink -f ~/.claude/skills` で分かる。

- `~/.claude/commands` / `~/.claude/skills` / `~/.claude/CLAUDE.md` が無ければ新規にシンボリックリンクを作成
- 既存のファイル/ディレクトリがあれば `<元のパス>.bak.<実行時刻>` に退避してからリンクを作成（データは消えず退避されるだけ）
- 既にこのリポジトリへリンク済みなら何もしない（再実行しても安全）
- `~/.claude/settings.json` に [claude-settings/user-settings.json](claude-settings/user-settings.json) の deny ルール（`.env` を読ませない・`sudo` を実行させない）を足す。既存の設定は残し、書き換える前に `settings.json.bak.<実行時刻>` を作る。`settings.json` 自体はマシンごとに持ち、共有しない
- このリポジトリの `core.hooksPath` を `.githooks` にし、コミット時に業務語チェック（[.githooks/pre-commit](.githooks/pre-commit)）が走るようにする

### today-todo viewer

`install.sh` が起動コマンド `~/.local/bin/today-todo-viewer` も作る（Windows ネイティブの `install.ps1` は作らないため、WSL で使う）。

前提: Node 18 以上。todo-import・セッション起動には PATH 上の `claude` CLI。足りないものは `install.sh` の最後に `note:` で表示される。

```bash
today-todo-viewer
```

http://localhost:3131 を開く。初回は todo ファイルが無いので、画面の「todo-import を実行」で `~/projects/*/docs/tasks/backlog.md` から作る。詳細は `today-todo/viewer/README.md`。

### Windows ネイティブ（`install.ps1`）

Windows 上でシンボリックリンクを作るには、以下のいずれかが必要です。

- 「開発者モード」を有効化（設定 > プライバシーとセキュリティ > 開発者向け）
- または管理者権限で PowerShell を実行

```powershell
cd C:\Users\<user>\dotfiles
.\install.ps1
```

動作（バックアップ・再実行時のスキップなど）は `install.sh` と同じです。

普段の開発が WSL 中心の場合、Windows ネイティブ側は必須ではありません。
Windows ネイティブの Claude Code も使う場合にのみ実行してください。

## 新しい skill を追加する

```bash
cd /mnt/c/Users/<user>/dotfiles   # 他マシンではそのクローン先
mkdir -p .claude/skills/<skill-name>

# SKILL.md を新規作成する（frontmatter は name / description の2つ）
#   → 書く前に「共有する範囲 — 業務ドメインを混入させない」の判定基準を確認する
cat > .claude/skills/<skill-name>/SKILL.md <<'EOF'
---
name: <skill-name>
description: <どんな時に使うか。Claude はこの説明文を見て起動を判断する>
---

# <skill-name>

（本文）
EOF

# 業務語のチェックはコミット時に pre-commit フックが自動で行う
# （パターン自体が業務語なので、リストは git 管理外の ~/.claude/local/ngwords.txt に置く）
git add .claude/skills/<skill-name>
git commit -m "Add <skill-name> skill"
git push
```

`~/.claude/skills` はこのリポジトリへのシンボリックリンクなので、
ファイルを追加・編集した時点で Claude Code 側にもすぐ反映されます。

## 別のマシン/環境で使う場合

同じ手順（クローン → `install.sh` または `install.ps1` 実行）を行うだけで、
同じ commands/skills/CLAUDE.md をそこでも使えるようになります。

## claude.ai で使う（プラグイン）

claude.ai（チャット・Cowork）には `~/.claude` の symlink が届かないため、このリポジトリをプラグインのマーケットプレイスとして読み込ませる。

- 追加: claude.ai の Customize > Plugins > Add > Add marketplace に `kawaii-kawauso/dotfiles` を入れ、`dotfiles` プラグインを追加する。Sync automatically をオンにすると push がそのまま反映される
- 載るスキル: `.claude-plugin/plugin.json` の `skills` に列挙したものだけ。手元のパス（`~/projects`・`~/.claude/` 配下）や手元のツールに依存するスキルは載せない。新しい skill がどこでも動くなら、ここにも足す
- commands・agents は載せていない（チャットは agents を読み込まない）

## 元に戻したい場合

```bash
rm ~/.claude/skills                                    # シンボリックリンクを削除
mv ~/.claude/skills.bak.<実行時刻> ~/.claude/skills      # 退避していた場合は復元
```

Windows の場合も同様に、対象を削除してから `.bak.<実行時刻>` を元の名前に戻してください。

## 外部由来の skill

次の skill は他人の成果物で、自作ではない。ライセンス条項に従って同梱している。

| skill | 出典 | ライセンス |
| --- | --- | --- |
| skill-creator | anthropics/skills | Apache License 2.0（同ディレクトリの LICENSE.txt） |
| mcp-builder | anthropics/skills | Apache License 2.0（同上） |
| theme-factory | anthropics/skills | Apache License 2.0（同上） |
| web-artifacts-builder | anthropics/skills | Apache License 2.0（同上） |
| webapp-testing | anthropics/skills | Apache License 2.0（同上） |
| doc-coauthoring | anthropics/skills | 未確認（LICENSE.txt 未同梱。frontmatter に `model: opus` を追記している） |
| landing-page-design | elayadesign/ai-design-skills | MIT License（同ディレクトリの LICENSE.txt） |
| correct | cursor/plugins（pstack） | MIT License（同ディレクトリの LICENSE.txt。日本語に直して調整） |
| blast-radius | cursor/plugins（pstack） | MIT License（同ディレクトリの LICENSE.txt。日本語に直して調整） |

## 利用可能な skill / command 一覧

<!-- SKILL_INDEX:START (gen_skill_index.py で自動生成。手で編集しない) -->

| 名前 | 種別 | 起動方法 | 説明 |
| --- | --- | --- | --- |
| artifact-page | skill | 自動（descriptionに合致する文脈で発火） | claude.ai のアーティファクト（公開するHTMLページ）を新しく作る・中身を直すときに、毎回 assets/template.html から組む。 計画・仕様まとめ・一覧・判断待ちの資料のように、ユーザーが読んで判断するページが対象。選ぶ欄は、ユーザーの判断で作る物が変わるときだけ置く。 ページの中身・見た目・操作・送り方に不満が出たら、そのページだけでなくこのskillとテンプレートも直す。 |
| blast-radius | skill | 自動（descriptionに合致する文脈で発火） | 変更が差分の外で何を壊し得るかを出荷前に調べ、「安全だと言える根拠の事実」を実際のコードを動かして確かめる。「この変更の影響範囲は」「何か壊れない？」「小さい差分だけど不安」「/blast-radius」と言われたときに使う。 |
| blog-article | skill | 自動（descriptionに合致する文脈で発火） | tech-blog-lib/neta/ に溜まったネタから1件（または関連する複数件）を選び、Zenn向け記事として tech-blog-lib/article/ に下書きする。「記事化して」「ブログ記事にして」「ネタを記事にまとめて」 と言われたときに使う。ネタの一次記録自体は別スキル（blog-neta）が担当し、本スキルは ネタを読者向けの記事構成に組み替え、社外に出せない固有名詞を一般化するところまでを担う。 |
| blog-claude-code-updates | skill | 自動（descriptionに合致する文脈で発火） | Claude Code 公式 CHANGELOG.md を取得し、手元の和訳ファイル（CHANGELOG.ja.md）にまだ無い 新しいバージョンだけを日本語訳して先頭に追記したうえで、ブログネタになりそうな項目を提示する。 「Claude Code のアップデート取って」「新しいリリースノートを訳して」「アップデート内容を取り込んで」 と言われたときに使う。ネタファイルの作成自体は blog-neta、記事化は blog-article が担当する。 |
| blog-neta | skill | 自動（descriptionに合致する文脈で発火） | 作業中に生まれた技術的な気づきを、tech-blog-lib/neta/ にブログのネタとして記録する。対象は2種類。 (1) AI訂正型: 「思い込みを指摘されて訂正した」「多義語やレイヤーの取り違えで行き違った」 「仕様の前提を勘違いしていた」といった、AIの誤りがユーザーの指摘で覆った出来事。 (2) ユーザー学び型: AIの誤りが起点でなくても、調査・説明を通じてユーザー自身の技術的な 原理・トレードオフ・仕組みの理解が深まった出来事。 自動発動条件: 上記いずれかに該当する出来事が起きたとき（ユーザーの指摘で自分の理解・報告が 覆った、用語やレイヤーの解釈が途中でズレていたと判明した、または技術的な原理・トレードオフの 理解が調査を通じて深まった、など）。 明示発動条件: 「これネタになりそう」「ネタ化して」「今日の作業でネタになりそうな話ある？」 「セッション振り返ってネタ拾って」と言われたとき。 記事に仕上げる作業は別スキル（blog-article）が担当し、本スキルはネタの一次記録のみ行う。 |
| check-todos | skill | 自動（descriptionに合致する文脈で発火） | 各プロジェクトの docs/tasks/backlog.md に残っている未完了タスク（`- [ ]` 項目）を横断的に 洗い出し、プロジェクトごとに要約してターミナルに表示する。日次で「今どのプロジェクトに 何が残っているか」を俯瞰したいときに使う。読み取り専用で、ファイルの作成・更新は行わない。 |
| code-comments | skill | 自動（descriptionに合致する文脈で発火） | コード・テストコード・コミットログ・コードコメントのどこに何を書くかを決めるときに使う。コードには How、テストコードには What、コミットログには Why、コードコメントには Why not を書き分ける。実装時とコミット・PR 作成時に使う。 |
| code-naming | skill | 自動（descriptionに合致する文脈で発火） | コードの識別子（変数・関数・メソッド・クラス・型・ファイル）に名前を付けるときに使う。get の濫用をやめ、何をして値を得るのかが名前から読み取れる状態にする。実装時と、実装計画でメソッド名・クラス名を決めるときの両方で使う。 |
| code-review-checklist | skill | 自動（descriptionに合致する文脈で発火） | Googleエンジニアリング・プラクティス（"What to look for in a code review"）に基づく、 観点網羅型のコードレビューを行う。設計・機能性・複雑性（オーバーエンジニアリング）・ テスト・命名・コメント（WHY vs WHAT）・スタイル・ドキュメンテーション・コンテキスト整合性の 各観点を一行ずつ確認し、「システムのコードの健康状態を改善するか」を最上位基準に判定する。 差分/PR/ブランチ/パスに対して「コードレビューして」「レビュー観点でチェックして」 「Googleの基準でレビューして」と言われたとき、あるいはコードレビューの相談を受けたときに使う。 ツール自体でPRコメント投稿は行わないコードレビュー専用skill（marketplace公式pluginの `code-review`とは別物）。指摘はReportFindingsで報告する。 |
| correct | skill | 自動（descriptionに合致する文脈で発火） | リポジトリでエージェントが繰り返している間違いを過去の履歴から探し、設計・型・lint・テストの順に、できるだけ機械的な方法で起こせなくする。「同じ間違いを何度も直している」「再発しないようにして」「/correct」と言われたときに使う。 |
| design-antipatterns | skill | 自動（descriptionに合致する文脈で発火） | 流行が去ると「手抜き」「押し付け」と嫌われるデザイン定型（自動カルーセル、同意ダイアログの誘導、ニューモーフィズム、半透明UIの可読性低下、Corporate Memphis、量産型LP構成、AI生成UIの定型など）を、UIを作る前の回避チェックとレビュー時の検出の両方に使う。UIやLPを新規生成・改修するとき、「AIっぽい見た目を避けたい」「ありがちなデザインになっていないか見て」「デザインのアンチパターンをチェックして」と言われたときに使う。 |
| diagram | skill | 自動（descriptionに合致する文脈で発火） | 図を描くとき（「図にして」「図で説明して」「シーケンス図/クラス図/状態遷移図を書いて」「構成図・フロー図がほしい」）に、伝えたい内容と読み手から適切な図種（UML等）を選び、Mermaid（既定）・PlantUML・draw.io（.drawio）で描く。draw.io は、依頼者が draw.io / .drawio を指定したとき、または既存の .drawio を直すときに使う。アーキテクチャ・データモデル・処理フロー・状態遷移・分岐ロジックを説明していて、文章だけでは関係性が伝わらないと判断したときにも使う。 |
| doc-coauthoring | skill | 自動（descriptionに合致する文脈で発火） | Guide users through a structured workflow for co-authoring documentation. Use when user wants to write documentation, proposals, technical specs, decision docs, or similar structured content. This workflow helps users efficiently transfer context, refine content through iteration, and verify the doc works for readers. Trigger when user mentions writing docs, creating proposals, drafting specs, or similar documentation tasks. |
| explain-visually | skill | 自動（descriptionに合致する文脈で発火） | 長大な設計文書・Pull Request・Issueを読み解き、図と短い文を組み合わせた解説HTMLを生成してブラウザで開く。生成したページ内の識別子を指定すると、その項目だけを掘り下げたページも作る。 |
| game-dev | skill | 自動（descriptionに合致する文脈で発火） | Claudeと一緒にゲームを作るときの進め方と判断基準（企画・コアループ検証、エンジン選定と実装設計、アート/サウンド/UIと手触り、テスト・バランス調整・リリース）。「ゲームを作りたい」「ゲームのプロトタイプを作って」「このゲームを面白くしたい」「エンジンは何がいい？」「ゲームをリリースしたい」と言われたとき、またはゲームのコード・レベル・数値・アセットを実装/レビューするときに使う。 |
| github-conventions | skill | 自動（descriptionに合致する文脈で発火） | worktree/ブランチの命名・分割判断、コミット粒度、push前の確認、PRのタイトル/本文の 書き方をまとめたGitHub運用ルール。EnterWorktreeでworktreeを作る前、複数の変更を ブランチに分けるかまとめるか迷ったとき、git commitやgit push・PR作成をする前に必ず 参照する。セッション内でだけ通じる省略名や作業コードネーム（「群B」「M1」「フェーズ2」等） をそのままworktree名やPRタイトルに使うと、そのセッションを見ていない人がブランチ一覧や PR一覧を眺めても何の変更か分からなくなる。また`credential.helper`未設定によるpush時の ハングなど、push前に踏みがちな落とし穴も扱う。 |
| github-pr-review-draft | skill | 自動（descriptionに合致する文脈で発火） | 他の開発者のGitHub PRを下読みしてレビューコメント案を作り、人間が承認した内容だけを保留(PENDING)レビュー経由で投稿する。自作PRの修正ループには codex-pr-review-loop / claude-pr-review-loop を使う。 |
| insights-ja | skill | 自動（descriptionに合致する文脈で発火） | `/insights` が生成した英語の利用状況レポート（HTML）を、構成を保ったまま日本語の Markdown に翻訳して所定のディレクトリへ保存する。`/insights` を実行した直後に 「日本語で読みたい」「日本語化して」と言われたとき、または過去に生成済みの レポートHTMLを後から日本語で読み直したいときに使う。翻訳と保存のみを行い、 レポートの再生成（セッション再分析）はしない。 |
| landing-page-design | skill | 自動（descriptionに合致する文脈で発火） | Complete system for building high converting landing pages: intake questions, page structure, layout selection, conversion copywriting, SEO, plus strict visual rules for typography, spacing, corner radius, backgrounds, hero layout, icons, and motion. Use this skill whenever building, editing, styling, reviewing, or writing copy for ANY landing page, marketing site, web UI, page section, component, or prototype, even when the user does not mention design, conversion, tokens, or a design system. Always consult it before choosing page sections, headlines, CTAs, fonts, font sizes, spacing values, border radii, background colors, icons, or transitions. |
| list-dirs | skill | 自動（descriptionに合致する文脈で発火） | 指定パス（省略時は ~/projects）配下のディレクトリ構成をツリー形式で表示する。 .git や node_modules など依存関係・生成物系のディレクトリはノイズになるため デフォルトで除外する。スマホなどの狭い画面から「次にどのディレクトリで 作業するか」を選ぶ前に候補を確認したいとき、「ディレクトリ一覧を見せて」 「配下の構成を教えて」「どんなプロジェクトがあるか教えて」と言われたときに使う。 |
| mcp-builder | skill | 自動（descriptionに合致する文脈で発火） | Guide for creating high-quality MCP (Model Context Protocol) servers that enable LLMs to interact with external services through well-designed tools. Use when building MCP servers to integrate external APIs or services, whether in Python (FastMCP) or Node/TypeScript (MCP SDK). |
| memory-inventory | skill | 自動（descriptionに合致する文脈で発火） | auto memory（~/.claude/projects/<project>/memory/）を棚卸しする。実測と鮮度検証で整理案を作り、AskUserQuestion でカテゴリ単位に合意を取りながら反映する。削除は archive 退避で可逆に保つ。「メモリ棚卸し」「memory-inventory」「メモリを整理して」で発動。 |
| model-routing | skill | 自動（descriptionに合致する文脈で発火） | タスクの性質に応じてOpus/Sonnet/Haikuやサブエージェントのmodelパラメータを使い分け、トークン消費を抑えつつ出力品質を落とさないための判断基準。「どのモデルを使うべきか」「コストを抑えたい」「サブエージェントのモデルを選ぶ」「モデルを切り替えるべきか」と考えたときに使う。 |
| repair-skill | skill | 自動（descriptionに合致する文脈で発火） | 失敗した Claude Code セッションのID（またはjsonlパス）を受け取り、そのセッションが使ったスキル・スラッシュコマンドの欠陥を履歴から診断し、判断のブレを独立サンプリングで確認したうえで、修正前後のテストで改善を確かめてから反映する。「このセッション失敗したので直して」「<セッションID> 直しておいて」と言われたときに使う。新規作成・大幅改訂した指示の反復改善は self-improve を使う。 |
| repeat-log | skill | 自動（descriptionに合致する文脈で発火） | 2回やった作業と2回踏んだミスを、PR本文の1行から自動で数えて書き出し、開発テンプレートの部品候補にする。PRを作る・本文を書くとき（「くり返し:」の行を書く）、「繰り返しを書き出して」「同じミスを何回した？」「テンプレートに入れる物は？」と言われたときに使う。 |
| security-by-design | skill | 自動（descriptionに合致する文脈で発火） | セキュリティ・バイ・デザイン（CISA "Secure by Design" / NIST SSDF / OWASP Proactive Controls）の 観点で、設計段階からセキュリティを組み込む。3モードを持つ: (A) 設計時の脅威モデリング — proposal.md/components.md 作成中に STRIDE で脅威を洗い出しセキュリティ節を書く、 (B) 設計・差分レビュー — 設計書やコード差分をデフォルト堅牢化・認証・ログ・依存関係の観点で指摘する、 (C) 既存システムの段階適用 — 改修対象モジュールに限って今回入れられる対策を提案する。 「セキュリティ観点で見て」「脅威モデリングして」「セキュアバイデザインでレビューして」 「この改修でついでに入れられるセキュリティ対策は？」と言われたとき、または認証・権限・個人情報・ 外部入力・外部公開APIを扱う設計を書くときに使う。 |
| semver | skill | 自動（descriptionに合致する文脈で発火） | セマンティックバージョニング（SemVer 2.0.0）のルールに基づき、変更内容から メジャー/マイナー/パッチのどれをインクリメントすべきかを判断する。パッケージや 仕様書（docs/specs/ 等）のバージョン番号をどう上げるか迷ったとき、Conventional Commits のtype（feat/fix/docs 等）からバージョン増分を導きたいときに使う。 |
| skill-creator | skill | 自動（descriptionに合致する文脈で発火） | Create new skills, modify and improve existing skills, and measure skill performance. Use when users want to create a skill from scratch, edit, or optimize an existing skill, run evals to test a skill, benchmark skill performance with variance analysis, or optimize a skill's description for better triggering accuracy. |
| theme-factory | skill | 自動（descriptionに合致する文脈で発火） | Toolkit for styling artifacts with a theme. These artifacts can be slides, docs, reportings, HTML landing pages, etc. There are 10 pre-set themes with colors/fonts that you can apply to any artifact that has been creating, or can generate a new theme on-the-fly. |
| to-html | skill | 自動（descriptionに合致する文脈で発火） | Markdown を、固定テンプレート（assets/template.html）に本文を流し込む形で、Hero・メトリクスカード・ 図表・コールアウト・TOC を備えたインフォグラフィック志向の HTML（同ディレクトリの `<basename>.html`）に 変換する。plan.md や実装レポートをブラウザで人に見せたいとき、md のままでは伝わりにくい数値や構造を 可視化したいとき、あるいは既存の HTML を md の変更に追従させたいときに使う。 |
| todo-format | skill | 自動（descriptionに合致する文脈で発火） | 各サブプロジェクトの docs/tasks/backlog.md に `- [ ]` / `- [x]` の行を書く・書き換えるときの1行の書式。 /init-change・/todo-propose・/init-ops-work・/archive が backlog.md に追記・移動するとき、 または手作業で backlog.md に項目を足すときに必ず参照する。 |
| todo-import | skill | 自動（descriptionに合致する文脈で発火） | 各プロジェクトの docs/tasks/backlog.md に残っている未完了タスクを、対話や分類なしで機械的に projects/today-todo/todo-YYYY-MM-DD.md へ列挙する。 一日の始まりに「今日やることは？」「今日のタスクは？」と聞かれたときに使う。 横断の残タスク一覧をターミナル表示するだけの check-todos とは異なり、ファイルを生成する。 `/todo-import <列名>` で1列だけ backlog.md から同期できる（「この列だけ反映して」と言われたとき）。 |
| track-issues | skill | 自動（descriptionに合致する文脈で発火） | 作業中に見つかったバグ・想定外の挙動を issue.md に発生時点で記録し、原因が判明した時点・ 解決した時点で同じ Issue に追記していく。デバッグや障害調査を伴う作業を始めるとき、 エラーや「なぜこうなるのか分からない挙動」が出てきたとき、問題の経緯を後から追える形で 残したいときに使う。作業後にまとめて書き起こすのではなく、その場で書き足すのが目的。 |
| uiux-review | skill | 自動（descriptionに合致する文脈で発火） | UI/UXのヒューリスティック評価を行う。スクリーンショット・デザインカンプ・ワイヤーフレーム・HTML/CSS・画面遷移図・実機のいずれかを入力に、ニールセンの10原則、WCAG 2.2（キー操作・読み上げ名・200%拡大を含む）、視覚的階層、フォーム設計、マイクロコピー（確認文・ツールチップ・語調）、フロー（フリクション・行き止まり・エッジケース・確認より取り消し）、画面の状態、ダークパターン（社会的証明・アンカリングを含む）、モバイル固有、デザイントークンと部品の状態の整合、ダークテーマ、通知、テーブル・グラフ、AI機能のUI、情報デザインの原則（余白・整列・グループ・配色・行間・情報量）、動き（目的・長さ・途中の操作・カクつき）、操作と流れのアンチパターン、量産された飾り（AIっぽいUI）などの観点から指摘を深刻度・確信度付きで出す。「この画面のUI/UXをレビューして」「ユーザビリティの問題点を教えて」「アクセシビリティをチェックして」「ダークパターンがないか確認して」「このフォームの使いやすさは」「このデザインを見て」「デザインシステムの整合をチェックして」「UI/UXのアンチパターンになっていないか見て」「AIっぽいUIになっていないかレビューして」「デザインの原則で見て」「余白や整列を見て」「動きを見て」「アニメーションをレビューして」と言われたときに使う。 |
| web-artifacts-builder | skill | 自動（descriptionに合致する文脈で発火） | Suite of tools for creating elaborate, multi-component claude.ai HTML artifacts using modern frontend web technologies (React, Tailwind CSS, shadcn/ui). Use for complex artifacts requiring state management, routing, or shadcn/ui components - not for simple single-file HTML/JSX artifacts. |
| webapp-testing | skill | 自動（descriptionに合致する文脈で発火） | Toolkit for interacting with and testing local web applications using Playwright. Supports verifying frontend functionality, debugging UI behavior, capturing browser screenshots, and viewing browser logs. |
| archive | command | `/archive` | dev系サブプロジェクト（docs/specs/ あり）の docs/changes/<change-name>/ を対象に、実装・ ドキュメント管理（checklist.md・specs/README.md・decisions.md・proposal.md）が完了しているかを検証したうえで docs/changes/archives/ へ移動する。 完了の最終判断は常にユーザーが行い、コマンドは事実確認と移動作業だけを担う。 「このchangeをアーカイブして」「完了したものをまとめてアーカイブして」と言われたときに使う。 ops系サブプロジェクトの yyyymmdd-<slug>/ は対象外（directry-rules.md 5章の既存フローに従う）。 |
| bals | command | `/bals` | 計画や設計について、共通理解に達するまで容赦なくインタビューする。決定木の各分岐を一つひとつ解決していく。計画をストレステストしたいとき、設計についてグリルされたいとき、または「grill me」と言ったときに使用する。 |
| checkpoint | command | `/checkpoint` | 長セッションの中間状態を保存する。API 500/401/レート制限による進捗喪失に備え、ユーザーが「checkpoint」「中間保存」「途中経過を残す」と言ったとき、または長時間の作業の節目で使用する。 |
| dotfiles-sync | command | `/dotfiles-sync` | 現在の環境の ~/.claude 配下（commands / skills / CLAUDE.md）と、install.sh がsymlinkする ~/projects 配下（_templates、self-work/directry-rules、self-work/document-rules 等）への 直接編集を dotfiles リポジトリに取り込み、リモートの最新を pull し、symlink が未設置なら 設置する。スキルやスラッシュコマンドを追加・修正した後、別マシンと設定を揃えたいとき、 symlink が切れて設定が読まれなくなったときに使う。commit と push は必ず確認を取る。 |
| game-proto | command | `/game-proto` | 1文のコンセプトから、コアループだけの試作ゲームを作って人が遊べる状態にする。 雛形のコピー → ルール実装 → 自動プレイでの赤信号検出 → 起動確認 → 判定ログ記入 → 報告までを1回で回す。 「ゲームの試作を作って」「このアイデアを遊べる形にして」と言われたとき、 または既存の試作に次の仮説を1つ入れるときに使う。面白さの判定は人が行う。 |
| game-review | command | `/game-review` | 作りかけのゲームを、自動プレイの計測と game-dev skill の基準に照らしてレビューし、 重い順の指摘と「次に試す仮説1つ」を出す。コードは変更しない。 「このゲームをレビューして」「なぜ面白くないのか見て」「次に何を直すべきか」と言われたときに使う。 |
| init-change | command | `/init-change` | 既存の SDD サブプロジェクト内に、変更1件ぶんのディレクトリ docs/changes/<日付>-<type>-<短い説明>/ を作り、proposal.md・components.md・decisions.md・checklist.md・specs/ の雛形を用意する。新しい改修・機能追加に着手する直前、実装より先に提案と設計を 書き起こす段階で使う。日付は自動付与する。版番号は付けない（リリース時に上げる）。 docs/tasks/backlog.md への1行追記も必須ステップとして行う。 |
| init-ops-work | command | `/init-ops-work` | 仕様駆動（SDD）ではなく運用（Ops）作業が中心のサブプロジェクトで、依頼1件ぶんの 作業ディレクトリ yyyymmdd-<slug>/（order.md, plan.md, src/, refs/, tasks/）を _templates/ops/ からコピーして作成する。運用・調査・データ修正の依頼を受けて着手するとき、 既存の ops サブプロジェクトに次の依頼が来たときに使う。 仕様書を伴う開発案件はこちらではなく /init-spec を使う。 |
| init-spec | command | `/init-spec` | サブプロジェクトに SDD の初期ディレクトリ構成（docs/specs, docs/tasks, docs/changes, docs/refs, src, tests）を _templates/dev/ からコピーして作成する。 新しいサブプロジェクトを立ち上げるとき、既存ディレクトリを SDD 構成に載せ替えるとき、 あるいは変更作業を始めようとして docs/specs/ がまだ無いと分かったときに使う。 Ops（運用）中心のサブプロジェクトはこちらではなく /init-ops-work を使う。 |
| merge-md | command | `/merge-md` | 2つ以上のMarkdownファイルをマージする。「Markdownをマージ」「md統合」「2つのmdをひとつに」「明細をマージ」と指示されたとき、または既存Markdownへの追記・統合作業全般で使用する。 |
| patch-report | command | `/patch-report` | 実装が一段落した時点で、plan.md と実際に変更したファイルを読んで report/patch-report-YYYYMMDD.md を書き出す。改修や依頼対応を終えて成果を関係者に 報告したいとき、何をなぜ変えたかを引き継ぎ用に残したいときに使う。 issue.md に未解決 Issue があれば「課題・リスク」として自動で取り込む。 |
| self-improve | command | `/self-improve` | agent 向けテキスト指示（skill / slash command / task プロンプト / CLAUDE.md 節 / コード生成プロンプト）を、バイアスを排した実行者に動かしてもらい、両面（実行者の自己申告 + 指示側メトリクス）で評価して反復改善する手法。改善が頭打ちになるまで回す。プロンプトや skill を新規作成・大幅改訂した直後、またはエージェントの挙動が期待通りにならない原因を指示側の曖昧さに求めたいときに使う。 |
| session-review | command | `/session-review` | 1か月分の Claude Code セッションを、観点ファイルに沿って振り返り、月次ジャーナルに書く。 技術選定と不採用案、AIの案を変えた箇所、レビュー・テストの有無などを事実ベースで拾う。 「今月の振り返り」「先月のセッションを振り返って」「/session-review 2026-10」と言われたときに使う。 |
| teach | command | `/teach` | このセッションで扱った内容を、チェックリストとクイズを使って段階的にユーザーへ理解させる 教師モードに入る。実装や調査が一段落した後、何をなぜそうしたのかを腹落ちさせたいとき、 引き継ぎや学習のために解説してほしいとき、「教えて」「理解したい」と言われたときに使う。 |
| todo-execute | command | `/todo-execute` | `/todo-propose`（引数なし・バッチモード）が today-todo/proposal-YYYY-MM-DD.md に書いた 「今日のゴールとマイルストーン（提案）」から、ユーザーが指定したマイルストーンID（例: `M1 M3`）を 実装する。対象サブプロジェクト単位でファイル競合マップを作り today-todo/plan-YYYY-MM-DD.md に 記録した上で、並列にサブエージェントを起動して実装・テスト検証・spec/backlog.mdへの反映まで進める。 マイルストーンの承認は $ARGUMENTS での明示指定のみで判定し、引数なし実行は一覧提示で停止する （AIが自己判定して全件実行することはない、2026-08-24確定）。 「提案したマイルストーンを実装してほしい」「M1を進めて」と言われたときに使う。 |
| todo-propose | command | `/todo-propose` | 対象サブプロジェクトの既存資材（コード・spec・過去のバッチ/ブランチ）を調査したうえで、 dev系（docs/specs/あり）なら docs/changes/<日付>-<type>-<短い説明>/ の proposal.md・components.md・checklist.md を、ops系（docs/specs/なし）なら yyyymmdd-<slug>/ の order.md・plan.md を埋める。backlog.md への同期も行う。対象項目がNotion起源（page_idを持つ） 場合は提案書をNotionチケットへ書き戻す（対応するtodo-source-*skillの定義に従う）。 提案書・作業計画書の作成で必ず停止し、 実装には進まない（承認後の実装は別途の通常のやり取りで行う）。 新しい改修・依頼に着手する前に、 調査結果をもとに提案書・作業計画書を書き起こしたいときに使う。 引数なしで実行すると today-todo/todo-YYYY-MM-DD.md の未完了項目をサブプロジェクト単位で サブエージェントに並列で振り分け、起票可否を判定した上で一括処理する（バッチモード）。 バッチモードでは最後に横断まとめを today-todo/proposal-YYYY-MM-DD.md へ書き出し、 今日着手するゴール・マイルストーンと提案モデル/エフォートも併記する。 両モードとも today-todo/work-log-YYYY-MM-DD.md に実行ログを追記する。 |

<!-- SKILL_INDEX:END -->
