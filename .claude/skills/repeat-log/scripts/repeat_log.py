#!/usr/bin/env python3
"""マージ済みPRの「くり返し:」の行と docs/repeats.md を数え、2回以上の物をMarkdownで書き出す。

標準ライブラリと gh CLI だけを使う。GitHubには読み取りだけを行う。
"""
import argparse
import base64
import json
import re
import subprocess
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

CATALOG = Path(__file__).resolve().parent.parent / "references" / "catalog.md"
PAGE_SIZE = 100
LINE = re.compile(r"^(?:[-*]\s+)?くり返し[:：]\s*(.*)$")
ENTRY = re.compile(r"^(ミス|作業)\s+`?([a-z0-9]+(?:-[a-z0-9]+)*)`?(?=$|[\s（(—:：、。])")


def table_rows(text, columns):
    """見出しと区切りを除いた、columns 列の表の行を返す。"""
    for line in text.splitlines():
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) == columns and cells[0] in ("ミス", "作業"):
            yield cells


def parse_catalog(text):
    return {name: (kind, meaning, part) for kind, name, meaning, part in table_rows(text, 4)}


def parse_body(body):
    """PR本文から (記録の一覧, 読めなかった行, 行が1つでもあるか) を返す。"""
    entries, broken, found, fenced = [], [], False, False
    for raw in (body or "").splitlines():
        line = raw.strip()
        if line.startswith("```"):
            fenced = not fenced
            continue
        match = None if fenced else LINE.match(line)
        if not match:
            continue
        found = True
        value = match.group(1).strip()
        if value.startswith("なし"):
            continue
        entry = ENTRY.match(value)
        if entry:
            entries.append((entry.group(1), entry.group(2)))
        else:
            broken.append(line)
    return entries, broken, found


def parse_ledger(text):
    """docs/repeats.md から (開始日, [(種類, 名前, PR番号)], 読めなかった行) を返す。"""
    start = re.search(r"^開始[:：]\s*(\d{4}-\d{2}-\d{2})", text, re.M)
    entries, broken = [], []
    for kind, name, evidence, _ in table_rows(text, 4):
        numbers = [int(n) for n in re.findall(r"#(\d+)", evidence)]
        if not numbers:
            broken.append(f"根拠のPR番号が無い: {name}")
        entries += [(kind, name, n) for n in numbers]
    # 列の数が違う行は表の行として読めないので、黙って落とさず知らせる
    rows = [l for l in text.splitlines() if re.match(r"^\|\s*(ミス|作業)\s*\|", l)]
    broken += [l for l in rows if not list(table_rows(l, 4))]
    return (start.group(1) if start else None), entries, broken


def tally(repos, catalog):
    """repos: {リポジトリ: {"ledger": 文字列かNone, "pulls": [マージ済みPR]}}"""
    counts, notes = defaultdict(set), []
    for repo, data in repos.items():
        start = None
        if data["ledger"] is None:
            notes.append(f"{repo}: docs/repeats.md が無い（過去の分と書き忘れは数えていない）")
        else:
            start, entries, broken = parse_ledger(data["ledger"])
            notes += [f"{repo}: docs/repeats.md の読めない行: {b}" for b in broken]
            if start is None:
                notes.append(f"{repo}: docs/repeats.md に「開始:」が無い（書き忘れは数えていない）")
            for kind, name, number in entries:
                counts[(kind, name)].add((repo, number))
        missing = []
        for pull in data["pulls"]:
            entries, broken, found = parse_body(pull["body"])
            notes += [f"{repo}#{pull['number']}: 読めない行: {b}" for b in broken]
            for kind, name in entries:
                counts[(kind, name)].add((repo, pull["number"]))
            # 日付だけの比較なので、入れた当日のPRは書き忘れに数えない
            if start and pull["merged_at"][:10] > start and not found:
                missing.append(pull["number"])
        if missing:
            shown = " ".join(f"#{n}" for n in sorted(missing)[-10:])
            notes.append(f"{repo}: 「くり返し:」の行が無いPR {len(missing)}件（新しい順の10件まで: {shown}）")
    for kind, name in counts:
        if name not in catalog:
            notes.append(f"catalog に無い名前: {kind} {name}")
        elif catalog[name][0] != kind:
            notes.append(f"種類が catalog と違う: {name}（記録は{kind}、catalog は{catalog[name][0]}）")
    return counts, notes


def format_evidence(places):
    grouped = defaultdict(list)
    for repo, number in sorted(places):
        grouped[repo].append(f"[#{number}](https://github.com/{repo}/pull/{number})")
    return "<br>".join(f"{repo.split('/')[1]}: {' '.join(links)}" for repo, links in grouped.items())


def render(counts, notes, catalog, minimum):
    out = ["# 2回やった作業と2回踏んだミス", "", "★ は複数のリポジトリで起きた物。", ""]
    ordered = sorted(counts.items(), key=lambda kv: (-len({r for r, _ in kv[1]}), -len(kv[1]), kv[0]))
    for kind, title in (("ミス", "踏んだミス"), ("作業", "やった作業")):
        rows = [(name, places) for (k, name), places in ordered if k == kind and len(places) >= minimum]
        out += [f"## {title}（{minimum}回以上、{len(rows)}件）", ""]
        if not rows:
            out += ["なし", ""]
            continue
        out += ["| 名前 | 回数 | 意味 | 部品の候補 | 根拠 |", "|---|---|---|---|---|"]
        for name, places in rows:
            _, meaning, part = catalog.get(name, (kind, "（catalog に無い）", "（未定）"))
            star = "★ " if len({r for r, _ in places}) > 1 else ""
            out.append(f"| {star}{name} | {len(places)} | {meaning} | {part} | {format_evidence(places)} |")
        out.append("")
    rare = [f"{k} {n}" for (k, n), places in ordered if len(places) < minimum]
    out += [f"## まだ{minimum}回に届かない物（{len(rare)}件）", "", "、".join(rare) or "なし", ""]
    out += [f"## 気になる所（{len(notes)}件）", ""] + ([f"- {n}" for n in notes] or ["なし"])
    return "\n".join(out) + "\n"


def gh_json(path):
    done = subprocess.run(["gh", "api", path], capture_output=True, text=True, encoding="utf-8")
    if done.returncode == 0:
        return json.loads(done.stdout)
    if "HTTP 404" in done.stderr:
        return None
    sys.exit(f"gh api {path} が失敗しました: {done.stderr.strip()}")


def fetch_repo(repo, ref):
    pulls, page = [], 1
    while True:
        batch = gh_json(f"repos/{repo}/pulls?state=closed&per_page={PAGE_SIZE}&page={page}")
        if batch is None:
            sys.exit(f"{repo} が見つからないか、読む権限がありません")
        pulls += [{k: p[k] for k in ("number", "merged_at", "body")} for p in batch if p["merged_at"]]
        if len(batch) < PAGE_SIZE:
            break
        page += 1
    suffix = f"?ref={ref}" if ref else ""
    found = gh_json(f"repos/{repo}/contents/docs/repeats.md{suffix}")
    ledger = None
    if found:
        ledger = base64.b64decode(found["content"]).decode("utf-8")
    return {"ledger": ledger, "pulls": pulls}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repos", nargs="+", metavar="owner/repo")
    parser.add_argument("--min", type=int, default=2, help="候補にする回数（既定 2）")
    parser.add_argument("--ref", help="docs/repeats.md を読むブランチ（既定はデフォルトブランチ）")
    args = parser.parse_args()
    names = list(dict.fromkeys(args.repos))
    with ThreadPoolExecutor(max_workers=4) as pool:
        repos = dict(zip(names, pool.map(lambda r: fetch_repo(r, args.ref), names)))
    catalog = parse_catalog(CATALOG.read_text(encoding="utf-8"))
    counts, notes = tally(repos, catalog)
    for name in names:
        print(f"{name}: マージ済みPR {len(repos[name]['pulls'])}件を読んだ", file=sys.stderr)
    if not counts:
        print("警告: 記録が0件でした", file=sys.stderr)
    sys.stdout.write(render(counts, notes, catalog, args.min))


if __name__ == "__main__":
    main()
