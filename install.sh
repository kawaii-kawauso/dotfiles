#!/usr/bin/env bash
set -euo pipefail

# dotfiles installer (WSL / Linux / macOS)
# .claude/commands, .claude/skills, .claude/CLAUDE.md を ~/.claude 以下へ、
# templates/ を ~/projects/_templates へ、
# self-work/directry-rules・self-work/document-rules を ~/projects/self-work 配下へ、
# today-todo viewer の起動ラッパーを ~/.local/bin へ、そのコードと spec を ~/projects/today-todo/viewer 配下へ
# シンボリックリンクします。
# 既存の実体ディレクトリ/ファイルがある場合は上書きせずタイムスタンプ付きで退避します。

DOTFILES_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLAUDE_DIR="${HOME}/.claude"
PROJECTS_DIR="${HOME}/projects"
TIMESTAMP="$(date +%Y%m%d%H%M%S)"

link() {
  local src="$1" # dotfiles 内の実体
  local dest="$2" # リンク先 (例: ~/.claude/skills)

  mkdir -p "$(dirname "$dest")"

  if [ -L "$dest" ]; then
    if [ "$(readlink "$dest")" = "$src" ]; then
      echo "skip (already linked): $dest"
      return
    fi
    echo "remove stale symlink: $dest"
    rm "$dest"
  elif [ -e "$dest" ]; then
    local backup="${dest}.bak.${TIMESTAMP}"
    echo "backup existing $dest -> $backup"
    mv "$dest" "$backup"
  fi

  ln -s "$src" "$dest"
  echo "linked: $dest -> $src"
}

link "${DOTFILES_DIR}/.claude/commands" "${CLAUDE_DIR}/commands"
link "${DOTFILES_DIR}/.claude/skills" "${CLAUDE_DIR}/skills"
link "${DOTFILES_DIR}/.claude/CLAUDE.md" "${CLAUDE_DIR}/CLAUDE.md"
link "${DOTFILES_DIR}/templates" "${PROJECTS_DIR}/_templates"
link "${DOTFILES_DIR}/self-work/directry-rules" "${PROJECTS_DIR}/self-work/directry-rules"
link "${DOTFILES_DIR}/self-work/document-rules" "${PROJECTS_DIR}/self-work/document-rules"
link "${DOTFILES_DIR}/scripts/today-todo-viewer" "${HOME}/.local/bin/today-todo-viewer"
link "${DOTFILES_DIR}/today-todo/viewer/docs/specs" "${PROJECTS_DIR}/today-todo/viewer/docs/specs"
for f in server.js index.html README.md tests; do
  link "${DOTFILES_DIR}/today-todo/viewer/${f}" "${PROJECTS_DIR}/today-todo/viewer/${f}"
done

# 公開リポジトリへの業務語混入をコミット時に止めるフック（.githooks/pre-commit）を有効にする
git -C "$DOTFILES_DIR" config core.hooksPath .githooks
echo "set: git core.hooksPath = .githooks (${DOTFILES_DIR})"

# ~/.claude/settings.json は共有せずマシンごとに持つ。共通の deny ルールだけを足し込む
if command -v python3 >/dev/null 2>&1; then
  python3 "${DOTFILES_DIR}/scripts/merge_claude_settings.py"
else
  echo "note: python3 が無いため ~/.claude/settings.json への deny ルール追加を飛ばしました（claude-settings/user-settings.json を手で足してください）"
fi

echo "done."

# today-todo-viewer を使うための前提を確かめ、足りないものだけを案内する
if ! command -v node >/dev/null 2>&1; then
  echo "note: today-todo-viewer には Node 18 以上が必要です（node が見つかりません）"
elif [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  echo "note: today-todo-viewer には Node 18 以上が必要です（現在: $(node -v)）"
fi
command -v claude >/dev/null 2>&1 || echo "note: claude CLI が PATH にありません。viewer の todo-import・セッション起動は使えません"
case ":${PATH}:" in
  *":${HOME}/.local/bin:"*) ;;
  *) echo "note: ~/.local/bin が PATH にありません。~/.bashrc 等に次を追記してください: export PATH=\"\$HOME/.local/bin:\$PATH\"" ;;
esac
echo "today-todo-viewer で起動し、http://localhost:3131 を開いてください"
