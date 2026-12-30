# 保存データの安全な読み書き

利用者のデータを端末の中に保存するときに使う。読めないデータを、黙って初期値で上書きしない。
破れたノートを捨てて新しいノートを置くのでなく、破れたノートを引き出しに残し、本人に伝えてから新しいノートを出す。

| 物 | 使う所 |
|---|---|
| `web/src/safe-save.js` | ウェブとスマホアプリ（localStorage） |
| `python/src/safe_save.py` | Python のアプリ（JSON ファイル。標準ライブラリだけ） |

| 起きること | 守り方 |
|---|---|
| 書いている途中でアプリや電源が落ちる | 前の中身か新しい中身のどちらかが残る。Python は別のファイルに書き切ってから置き換える |
| 保存が壊れている・今のアプリが知らない形 | 元を別の名前で退避してから、読めなかったことを返す |
| 退避する空きが無い | ウェブは書くのを断り、Python は例外を投げる。元は残る |
| 新しい版のアプリが書いた保存を、古い版で開く | 書かずに知らせる |
| 数でない値（NaN）が状態に入った | 書かずに失敗を返す。前の保存は残る |

## 入れ方

使う方だけを、プロジェクトの直下でコピーする。

```bash
T=$HOME/projects/_templates/dev/parts/safe-save
mkdir -p src tests
cp -n "$T"/web/src/* src/; cp -n "$T"/web/tests/* tests/         # ウェブ
cp -n "$T"/python/src/* src/; cp -n "$T"/python/tests/* tests/   # Python
```

テストは `node --test tests/safe-save.test.mjs`、`python3 tests/test_safe_save.py`。

### ウェブ

```js
import { createSafeSave } from './safe-save.js';

const save = createSafeSave({
  key: 'my-app',
  schema: 1,
  isValid: (data) => Array.isArray(data?.items),
});

const { status, data, isWritable } = save.read();   // 起動時に1回
if (status === 'unreadable') showNotice('前のデータを読めませんでした。控えは残してあります。');
if (status === 'newer') showNotice('新しい版で保存したデータです。再読み込みしてください。');
if (!isWritable) showNotice('この端末では保存できません。');

const result = save.write({ items });
if (!result.ok) showNotice('保存できませんでした。');
```

控えは `save.listQuarantined()` で取り出せる。設定画面などに、コピーする入口を付ける。

### Python

```python
from safe_save import NewerSchemaError, read_json, write_json

data, broken_path = read_json(path, 1, is_valid)   # NewerSchemaError と OSError は握りつぶさない
if broken_path:
    show_notice(f"設定を読めませんでした。元のファイルは {broken_path} に残しました。")
if data is None:
    data = default_data()
write_json(path, data, 1)
```

## 使うときの決まり

- 一緒に変わる物は、1つの保存にまとめて1回で書く。所持金と持ち物を別々に書くと、間で閉じたとき片方だけ変わる
- 手に入れた時点で書く。結果画面を閉じた後に書くと、画面の途中で閉じたとき消える
- 前の版で読めない形に変えたら `schema` を1つ上げ、`migrate` に古い形からの直し方を足す
- すでに保存があるアプリに入れるときは、`{ schema, data }` の形に包み直す処理を先に入れる。そのまま入れると、今までの保存を読めない物として退避する

## 守れないこと

- 端末やブラウザがデータを丸ごと消すこと（ブラウザのデータ削除、アプリの削除）。残したいならサーバーか書き出しが要る
- 2つのタブで同時に開いたときの上書き。後から書いた方が残る
- Python で書いている途中に強制終了すると、`.part` で終わる一時ファイルが残る。消してよい
