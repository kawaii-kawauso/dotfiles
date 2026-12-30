import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import repeat_log as rl

CATALOG = {"child-stdin": ("ミス", "意味", "部品")}


def pull(number, body, merged_at="2026-02-01T00:00:00Z"):
    return {"number": number, "body": body, "merged_at": merged_at}


class RepeatLogTest(unittest.TestCase):
    def test_PR本文の行を種類と名前で読む(self):
        body = "前文\nくり返し: ミス child-stdin\r\n- くり返し：作業 server-guards（回数の上限）"
        self.assertEqual(
            rl.parse_body(body),
            ([("ミス", "child-stdin"), ("作業", "server-guards")], [], True))

    def test_なしは記録しないが書き忘れにもしない(self):
        self.assertEqual(rl.parse_body("くり返し: なし"), ([], [], True))

    def test_書式の違う行は黙って捨てず返す(self):
        for line in ("くり返し: child-stdin", "くり返し: ミス Child_Stdin", "くり返し: ミス"):
            self.assertEqual(rl.parse_body(line), ([], [line], True))

    def test_コードブロックの中の例は数えない(self):
        self.assertEqual(rl.parse_body("```\nくり返し: ミス child-stdin\n```"), ([], [], False))

    def test_本文が空のPRも読める(self):
        self.assertEqual(rl.parse_body(None), ([], [], False))

    def test_同じPRは台帳と本文の両方にあっても1回と数える(self):
        ledger = "開始: 2026-01-01\n| ミス | child-stdin | #6 #14 | 説明 |"
        counts, _ = rl.tally({"o/r": {"ledger": ledger, "pulls": [pull(14, "くり返し: ミス child-stdin")]}}, CATALOG)
        self.assertEqual(counts[("ミス", "child-stdin")], {("o/r", 6), ("o/r", 14)})

    def test_別のリポジトリの1回ずつは2回になり星が付く(self):
        repos = {r: {"ledger": None, "pulls": [pull(1, "くり返し: ミス child-stdin")]} for r in ("o/a", "o/b")}
        counts, notes = rl.tally(repos, CATALOG)
        self.assertIn("| ★ child-stdin | 2 |", rl.render(counts, notes, CATALOG, 2))

    def test_1回だけの物は候補に出さず名前だけ並べる(self):
        counts, notes = rl.tally({"o/r": {"ledger": None, "pulls": [pull(1, "くり返し: ミス child-stdin")]}}, CATALOG)
        report = rl.render(counts, notes, CATALOG, 2)
        self.assertNotIn("| child-stdin |", report)
        self.assertIn("ミス child-stdin", report)

    def test_開始日より後で行の無いPRだけを書き忘れに数える(self):
        pulls = [pull(1, "", "2026-01-31T23:00:00Z"), pull(2, "", "2026-02-01T00:00:00Z")]
        _, notes = rl.tally({"o/r": {"ledger": "開始: 2026-01-31", "pulls": pulls}}, CATALOG)
        self.assertEqual(len(notes), 1)
        self.assertIn("1件", notes[0])
        self.assertIn("#2", notes[0])

    def test_catalogに無い名前と種類の違いを知らせる(self):
        body = "くり返し: ミス brand-new\nくり返し: 作業 child-stdin"
        _, notes = rl.tally({"o/r": {"ledger": "開始: 2026-12-31", "pulls": [pull(1, body)]}}, CATALOG)
        self.assertEqual(len(notes), 2)

    def test_台帳の列の数が違う行を知らせる(self):
        _, entries, broken = rl.parse_ledger("開始: 2026-01-01\n| ミス | child-stdin | #6 |")
        self.assertEqual((entries, len(broken)), ([], 1))

    def test_同梱のcatalogは全行読めて名前が重ならない(self):
        text = rl.CATALOG.read_text(encoding="utf-8")
        rows = [l for l in text.splitlines() if l.startswith(("| ミス", "| 作業"))]
        self.assertEqual(len(rl.parse_catalog(text)), len(rows))
        self.assertGreater(len(rows), 0)


if __name__ == "__main__":
    unittest.main()
