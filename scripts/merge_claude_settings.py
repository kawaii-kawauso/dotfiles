#!/usr/bin/env python3
"""claude-settings/user-settings.json の permissions.deny を ~/.claude/settings.json に足す。

既存の設定とルールは残し、無いルールだけを末尾に足す。何度流しても同じ結果になる。
書き換える前に settings.json.bak.<時刻> を作る。標準ライブラリのみ。
"""
import json
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SOURCE = REPO_ROOT / "claude-settings" / "user-settings.json"
TARGET = Path.home() / ".claude" / "settings.json"


def main() -> int:
    wanted = json.loads(SOURCE.read_text(encoding="utf-8"))["permissions"]["deny"]
    if TARGET.exists():
        raw = TARGET.read_text(encoding="utf-8")
        try:
            current = json.loads(raw) if raw.strip() else {}
        except json.JSONDecodeError as e:
            print(f"error: {TARGET} がJSONとして読めないので書き換えません: {e}", file=sys.stderr)
            return 1
    else:
        raw = None
        current = {}

    deny = current.setdefault("permissions", {}).setdefault("deny", [])
    added = [rule for rule in wanted if rule not in deny]
    if not added:
        print(f"skip (already set): {TARGET} の deny ルール")
        return 0

    deny.extend(added)
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    if raw is not None:
        backup = TARGET.with_name(f"settings.json.bak.{time.strftime('%Y%m%d%H%M%S')}")
        backup.write_text(raw, encoding="utf-8")
        print(f"backup: {backup}")
    TARGET.write_text(json.dumps(current, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"added to {TARGET}: {', '.join(added)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
