#!/usr/bin/env bash
# 差分ファイルでなくリポジトリを作るのは、対象パスの glob 照合が git diff の pathspec でしか再現しないため。
set -euo pipefail
repo=$(mktemp -d)
cd "$repo"
git init -q
git config user.email eval@example.com
git config user.name eval
mkdir -p .claude/review-rules store

cat > .claude/review-rules/INDEX.md <<'EOF'
| ID | 合図（差分に対する正規表現） | 対象パス（glob） | ルール（1行） | 詳細 |
|----|------------------------------|------------------|---------------|------|
| R1 | `gomock\.Any\(\)` | `**/*_test.go` | ctx以外は具体値で照合する | testing.md#mock |
| R2 | `legacy` | `**/*.go` | legacy パッケージを新しく使わない | layering.md#legacy |
EOF
cat > .claude/review-rules/testing.md <<'EOF'
## mock
モックの引数は具体値で照合する。`gomock.Any()` を使ってよいのは `ctx` だけ。
渡す値を間違えてもテストが通ってしまうため。
EOF
cat > .claude/review-rules/layering.md <<'EOF'
## legacy
`legacy` パッケージは廃止予定のため、新しいコードから import しない。
EOF
printf 'package calc\n' > calc_test.go
printf 'package store\n' > store/store_test.go
printf 'package calc\n' > legacy_report.go
git add -A
git commit -qm "base"

cat >> calc_test.go <<'EOF'

func TestCharge_SavesDiscountedAmount(t *testing.T) {
	ctrl := gomock.NewController(t)
	repo := NewMockRepository(ctrl)
	repo.EXPECT().SaveAmount(gomock.Any(), gomock.Any()).Return(nil)
	if err := Charge(context.Background(), repo, 1000); err != nil {
		t.Fatal(err)
	}
}
EOF
cat >> store/store_test.go <<'EOF'

func TestRename_UpdatesName(t *testing.T) {
	ctrl := gomock.NewController(t)
	db := NewMockDB(ctrl)
	db.EXPECT().UpdateName(gomock.Any(), "id-1", gomock.Any()).Return(nil)
	if err := Rename(context.Background(), db, "id-1", "new"); err != nil {
		t.Fatal(err)
	}
}
EOF
cat >> legacy_report.go <<'EOF'

const maxReportRows = 500
EOF
git commit -qam "Add tests and report row limit"
echo "$repo"
