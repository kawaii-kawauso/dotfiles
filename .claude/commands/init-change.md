---
name: init-change
model: haiku
description: |
  既存の SDD サブプロジェクト内に、変更1件ぶんのディレクトリ
  docs/changes/<日付>-<type>-<短い説明>/ を作り、proposal.md・components.md・decisions.md・checklist.md・specs/
  の雛形を用意する。新しい改修・機能追加に着手する直前、実装より先に提案と設計を
  書き起こす段階で使う。日付は自動付与する。版番号は付けない（リリース時に上げる）。
  docs/tasks/backlog.md への1行追記も必須ステップとして行う。
---

# /init-change — 変更ディレクトリ初期化

`docs/changes/<日付>-<type>-<短い説明>/` を新規作成し、`proposal.md`・`components.md`・`decisions.md`・`checklist.md`・`specs/`（delta spec用）の雛形を用意する。
`/todo-propose` の前段、または `/todo-propose` を使わず手動で変更作業を始める際に使う。
どちらの経路でも `docs/tasks/backlog.md` への追記は本コマンド内で必ず行う（省略不可。`directry-rules.md` 4.3・4.4）。
詳細ルールは `self-work/directry-rules/directry-rules.md` の1章・4章（特に4.1・4.4）を参照。

## 引数

`$ARGUMENTS` に `<change-name>`（Conventional Commitsの `<type>-<短い説明>` 形式、例: `feat-add-login-api`）を渡す。
`<type>` が省略された形（例: `add-login-api`）で渡された場合は、typeをユーザーに確認する。
カレントディレクトリの `docs/changes/` 配下に作成する。

## ディレクトリ命名規則

`<作成日8桁>-<change-name>`（例: `20260812-feat-add-login-api`）。`change-name` 自体は
`<type>-<短い説明>` の形（Conventional Commits準拠）で、全体として概ね20文字以内を目安にする。

- **作成日**: コマンド実行日を `YYYYMMDD` 形式で先頭に付与する。
- **バージョンは付けない**: 並行するブランチが同じ `docs/specs/VERSION` から次の番号を計算すると、同じ番号が
  複数でき、後からの振り直しとリンク修正が要る。`docs/specs/VERSION` もこのコマンドでは変更しない。
  版はリリース時にまとめて上げる（directry-rules.md 4.1）。
- 既存ディレクトリは、旧フォーマット（`v0.2.0-feat-add-login-api-20260812`、`<連番4桁>-<日付>-<change-name>`）でも
  リネームしない。この形式は新規作成分にのみ適用する（directry-rules.md 4.1「既存ディレクトリは凍結」）。

## ワークフロー

1. **change-name の確認**
   - `$ARGUMENTS` が空ならユーザーに `<type>-<短い説明>` を尋ねる。typeが無ければ補って確認する。
   - カレントディレクトリに `docs/specs/` が存在しない場合、SDD構成が未初期化である旨を伝え、先に `/init-spec` の実行を提案する（提案のみ、勝手に実行しない）。

2. **重複チェック**
   - `docs/changes/` 配下に同じ `change-name`（日付と、旧フォーマットのバージョンを除いた部分）を持つディレクトリが既に存在する場合は、上書きせずユーザーに確認する。

3. **ディレクトリ名の確定**
   - 上記「ディレクトリ命名規則」に従い、当日日付から `<日付>-<change-name>` を組み立てる。

4. **テンプレートコピーとプレースホルダー置換**
   - `$HOME/projects/_templates/dev/docs/changes/<change-name>/` の
     `proposal.md`・`components.md`・`decisions.md`・`checklist.md`・`specs/` を `docs/changes/<日付>-<change-name>/` にコピーする:
     ```bash
     cp -R $HOME/projects/_templates/dev/docs/changes/\<change-name\>/. docs/changes/<日付>-<change-name>/
     ```
   - コピーしたファイル内のプレースホルダー文字列 `<change-name>` を、実際の change-name（日付は含めない）に置換する
     （`proposal.md`・`decisions.md`・`checklist.md`・`specs/README.md` の見出しに含まれる）。
   - `decisions.md` は`$HOME/projects/self-work/document-rules/decisions-authoring.md`の規約に従って埋める。
   - `specs/README.md` 内の `<dir>` を、実際の変更ディレクトリ名（`<日付>-<change-name>`）に置換する。

5. **backlog.mdへの追記（必須）**
   - カレントディレクトリの `docs/tasks/backlog.md` が無ければ、`mkdir -p docs/tasks` の上、
     `$HOME/projects/_templates/dev/docs/tasks/backlog.md` を `docs/tasks/backlog.md` としてコピーして新規作成する。
   - `## 進行中` の下に `### <テーマ名>`（change-name ではなく日本語の成果物名。`todo-format` skill「見出し」）を立て、その下に同 skill の書式で1行追記する（同じ変更ディレクトリへのリンクを持つ行が既に無いか確認してから）。
     ```
     - [ ] <何をするかの要約> → [docs/changes/<日付>-<change-name>/proposal.md](../changes/<日付>-<change-name>/proposal.md)
     ```
   - `/todo-propose` 経由で本コマンドが呼ばれた場合（A-1経由）は、`/todo-propose` 側A-3が
     この行のステータスを更新する前提とし、ここでは重複追記しない（既存行があれば流用）。
   - 過去にこの追記が漏れ、変更が `backlog.md` に一度も反映されないまま日次棚卸しから漏れた
     事例がある（`directry-rules.md` 4.3・4.4）。手動作成・`/todo-propose`経由のどちらでも省略しない。

6. **完了報告**
   - 作成したパス（`docs/changes/<日付>-<change-name>/proposal.md` など）をユーザーに報告する。
   - `specs/README.md` に「今回触る予定の大本spec・節」を記入する工程が残っている旨も伝える
     （着手時＝予定、完了時＝diffで確定の2段。詳細は `directry-rules.md` 4.2）。
   - `docs/tasks/backlog.md` に追記した行へのパスも報告に含める。

## 注意事項

- `docs/specs/`（正式spec）は `/init-change` の時点では変更しない。実装フェーズで直接更新し、
  その差分を `specs/` に unified diff で残す（`directry-rules.md` 4.2）。
- `specs/`（delta spec）は `README.md`（索引と生成手順の雛形）付きで作成する。
  **未実装コマンドに責務を預けない**（`directry-rules.md` 4.2）。
- 既存のディレクトリ名を変更する場合は、変更前のディレクトリ名で `grep -rn` を実行し、
  ヒットした全ファイル（`.md` だけでなく `.drawio` 等のテキスト内埋め込みも含む）のリンクを更新してから完了とする
  （`self-work/directry-rules/directry-rules.md` 4章参照）。
- 手順5（backlog.mdへの追記）は省略不可。`docs/tasks/backlog.md` に対応行が無いまま変更ディレクトリの
  実装作業に着手しない（`directry-rules.md` 4.4）。
