# サーバーのひな形（Cloudflare Workers と D1）

画面の裏で動く小さなサーバーを作るときの出発点。Workers は処理を動かす場所、D1 はデータベース。
水道でいえば、蛇口ごとに出る量の上限があり、家全体の元栓もある状態で始める。1人が出しっぱなしにしても、請求が際限なく増えない。

| 物 | 防ぐこと |
|---|---|
| `server/wrangler.jsonc` | 確認用と本番の取り違え。何も付けないと確認用に出る。データベースも別 |
| `server/src/budget.js` | お金のかかる処理の使いすぎ。同時に来た要求でも、1日の上限を超えない |
| `server/src/line.js` | IPv6 の下の桁を変えて、回数の上限を抜けること |
| `server/src/read-json-body.js` | 大きな本文を送りつけて、メモリを使わせること |
| `server/test/` | 上の守りが外れること。手元の本物の D1 に、20件を同時に送って確かめる |

## 入れ方

依存（`wrangler`）の追加と、Cloudflare にデータベースを作る操作がある。どちらも、始める前にユーザーに確かめる。

```bash
T=$HOME/projects/_templates/dev/parts/worker-api
cp -Rn "$T"/server .
cd server && npm i -D wrangler
```

`wrangler.jsonc` の `<app-name>` と `<app-domain>` を置き換える。`npm test` は、データベースを作る前でも手元で動く。

Cloudflare に出すとき:

1. `npx wrangler d1 create <app-name>-preview` と `npx wrangler d1 create <app-name>` を流し、出てきた ID を `wrangler.jsonc` のそれぞれの `database_id` に書く
2. 確認用: `npm run migrate:preview` の後に `npm run deploy:preview`。出てきた URL の `/v1/health` が `{"ok":true}` を返すのを見る
3. 本番: `npx wrangler deploy --dry-run --env production` で本番のデータベースを指すのを見てから、`npm run migrate:production` と `npm run deploy:production`

## 使うときの決まり

- お金のかかる処理（AI や外の API）は、呼ぶ前に `reserveBudget` で押さえる。上限は `DAILY_BUDGET`。失敗して実際には使わなかった分も、その日は戻らない
- 上限や残高の確かめは、読んでから書く2つの文に分けない。1つの SQL の `WHERE` で確かめながら書き、書けたかどうかを `RETURNING` で見る
- 上限を足したら、同時に送るテストも足す（`test/api.test.js` の1つ目を写す）
- 表の変更は、`migrations/` に番号順の新しいファイルを足す。当てた後のファイルは直さない。列を消す・名前を変えるときは、新しい Worker を出した後の別の回にする（先に消すと、動いている古い Worker が落ちる）
- 秘密の値は `npx wrangler secret put <名前>` で人が入れる。設定ファイルにもコードにも書かない。確認用と本番で別に入れる

## 守れないこと

- 回線ごとの回数は、Cloudflare の場所ごとのおおよその数え方で、上限を少し超えることがある（[公式の説明](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)）。携帯の回線は大勢で1つの番号を使うので、上限をきつくすると関係ない人まで止まる。正確に守りたい上限は `budget.js` の形で書く
- Workers と D1 そのものの料金の上限。`DAILY_BUDGET` が止めるのは、`reserveBudget` を通した処理だけ
- だれが使っているかの確かめ（ログイン）。要るなら別に作る
