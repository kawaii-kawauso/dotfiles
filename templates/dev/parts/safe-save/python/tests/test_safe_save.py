import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src"))
import safe_save


def is_valid(data):
    return isinstance(data, dict) and isinstance(data.get("coins"), int)


class SafeSaveTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = folder.name
        self.path = os.path.join(self.folder, "setting.json")

    def put(self, raw):
        with open(self.path, "wb") as file:
            file.write(raw)

    def read(self, **options):
        return safe_save.read_json(self.path, 2, is_valid, **options)

    def test_書いた物を読める(self):
        self.assertEqual(self.read(), (None, None))
        safe_save.write_json(self.path, {"coins": 5}, 2)
        self.assertEqual(self.read(), ({"coins": 5}, None))
        self.assertEqual(os.listdir(self.folder), ["setting.json"])

    def test_古い形は直して読む(self):
        self.put(b'{"schema":1,"data":{"gold":7}}')
        data, _ = self.read(migrate=lambda old, from_schema: {"coins": old["gold"]})
        self.assertEqual(data, {"coins": 7})

    def test_読めないファイルは退避し元の中身が残る(self):
        for raw in (b"", b'{"schema":2,"da', b"\xff\xfe", b"[]", b"null", b'{"coins":1}', b'{"schema":2,"data":{"coins":"5"}}'):
            with self.subTest(raw=raw):
                self.put(raw)
                data, broken_path = self.read()
                self.assertIsNone(data)
                safe_save.write_json(self.path, {"coins": 0}, 2)
                with open(broken_path, "rb") as file:
                    self.assertEqual(file.read(), raw)

    def test_新しい版のファイルは動かさない(self):
        raw = b'{"schema":3,"data":{}}'
        self.put(raw)
        with self.assertRaises(safe_save.NewerSchemaError):
            self.read()
        with open(self.path, "rb") as file:
            self.assertEqual(file.read(), raw)

    def test_書く途中で失敗しても前の中身が残り一時ファイルも残らない(self):
        safe_save.write_json(self.path, {"coins": 5}, 2)
        for target in ("os.fsync", "os.replace"):
            with self.subTest(target=target), mock.patch(target, side_effect=OSError("ディスクが一杯")):
                with self.assertRaises(OSError):
                    safe_save.write_json(self.path, {"coins": 6}, 2)
            self.assertEqual(self.read(), ({"coins": 5}, None))
            self.assertEqual(os.listdir(self.folder), ["setting.json"])

    def test_数でない値は書かない(self):
        safe_save.write_json(self.path, {"coins": 5}, 2)
        with self.assertRaises(ValueError):
            safe_save.write_json(self.path, {"coins": float("nan")}, 2)
        self.assertEqual(self.read(), ({"coins": 5}, None))


if __name__ == "__main__":
    unittest.main()
