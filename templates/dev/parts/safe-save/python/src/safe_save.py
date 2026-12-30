"""JSON ファイルの保存。途中で落ちても前の中身が残り、読めないファイルを上書きで消さない。"""

import json
import os
import tempfile
from datetime import datetime


class NewerSchemaError(Exception):
    """新しい版のアプリが書いたファイル。上書きせず、更新を促す。"""


def write_json(path, data, schema):
    # NaN は JSON の決まりに無く、ほかの言語で読めなくなるので allow_nan=False で止める
    content = json.dumps({"schema": schema, "data": data}, ensure_ascii=False, indent=2, allow_nan=False)
    directory = os.path.dirname(os.path.abspath(path))
    os.makedirs(directory, exist_ok=True)
    # 別のディスクへの os.replace は失敗するので、一時ファイルは同じフォルダに置く
    descriptor, temp_path = tempfile.mkstemp(dir=directory, prefix=os.path.basename(path) + ".", suffix=".part")
    try:
        with open(descriptor, "w", encoding="utf-8") as file:
            file.write(content)
            file.flush()
            # 書き切る前に置き換わると、停電のあとに空のファイルが残ることがある
            os.fsync(file.fileno())
        os.replace(temp_path, path)
    except BaseException:
        os.unlink(temp_path)
        raise


def read_json(path, schema, is_valid, migrate=lambda data, from_schema: data):
    """(data, broken_path) を返す。

    ファイルが無ければ (None, None)。読めなければ元を退避し (None, 退避先)。退避先があれば必ず画面で知らせる。
    開く権限が無い・退避できないときは OSError を投げる。そのまま初期値で書くと元が消えるので、握りつぶさない。
    """
    try:
        with open(path, "rb") as file:
            raw = file.read()
    except FileNotFoundError:
        return None, None
    try:
        saved = json.loads(raw.decode("utf-8"))
        from_schema = saved["schema"]
        if from_schema > schema:
            raise NewerSchemaError(path)
        data = saved["data"] if from_schema == schema else migrate(saved["data"], from_schema)
        if not is_valid(data):
            raise ValueError("今の形として使えない")
        return data, None
    except NewerSchemaError:
        raise
    except Exception:
        broken_path = f"{path}.broken-{datetime.now():%Y%m%d-%H%M%S-%f}"
        os.replace(path, broken_path)
        return None, broken_path
