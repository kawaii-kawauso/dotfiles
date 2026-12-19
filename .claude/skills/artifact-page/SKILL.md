---
name: artifact-page
description: |
  claude.ai のアーティファクト（公開するHTMLページ）を新しく作る・中身を直すときに、毎回 assets/template.html から組む。
  計画・仕様まとめ・一覧・判断待ちのように、ユーザーが読んで、選んで、Claude に返すページが対象。
  ページの見た目・操作・送り方に不満が出たら、そのページだけでなくテンプレートも直す。
---

# artifact-page — 決まった型でページを作り、直す

ページごとにCSSと送信処理を書き起こさず、`${CLAUDE_SKILL_DIR}/assets/template.html` の差し込み5か所だけを埋める。`${CLAUDE_SKILL_DIR}` が展開されない環境では、このSKILL.mdがあるディレクトリに読み替える。

- 見た目がページごとにぶれない
- 「選んで送る」が毎回動く（`room` の宣言を手順に入れてある）
- 不満を型に1回直せば、次のページから全部に効く

## 使わない場合

- アーティファクトの `guide`（intent つき）が型（Slides・Docs・Data・Whiteboard・Sheets）を選んだ依頼。型に従う
- ゲーム・LP・作品など、見た目そのものが成果物のページ
- ユーザーが別の見た目を指定したとき。指定が型の直しで済むなら型を直す（後述）

## 差し込み

| 差し込み | 書くもの |
|---|---|
| `{{TITLE}}`（2か所） | ページ名。ユーザーの呼び方か、2〜4語 |
| `{{SEARCH}}` | 何のページで、何ができるかを2〜4文、600字未満。人名・非公開の事情は書かない |
| `{{LEAD}}` | `<p>` を1〜3行。1行目は `<b>結論:</b>`、次に読んだ人がすること |
| `{{QUESTIONS}}` | 問いのJSON配列。問いが無ければ `[]`（「決めること」節ごと消える） |
| `{{BODY}}` | `<section id="英数字"><div class="wrap"><h2>言い切る見出し</h2>…</div></section>` を並べる |

色とフォントを変えるのは `<style id="theme">` の中だけ。それ以外のCSSとスクリプトは書き換えない。プロジェクトに決まった色・フォントがあれば、変数の値をそれに差し替える。

### 問いのJSON

```json
[
 {"id":"cast","title":"投げの距離を、弾く強さだけで決めるか",
  "options":[
   {"value":"keep","label":"今のまま","desc":"押さえた長さ×弾く強さ","rec":true,"img":"img/a.jpg"},
   {"value":"cut","label":"弾く強さだけ","desc":"押さえて溜める操作をなくす"}],
  "img":"img/now.jpg",
  "info":[["今","押さえた長さと弾く強さで決まる"],["気になる点","細かい調整が減る"]],
  "more":{"summary":"並べて見る","text":"補足","figs":[{"img":"img/b.jpg","cap":"説明"}]},
  "decided":"keep"}
]
```

- 必須は `title` と `options`（2つ以上、`value` は英数字・`_`・`-`）。ほかは要るときだけ
- `rec:true`（おすすめ）は1問に1つまで。付けた選択肢が最初から選ばれる
- `decided` を付けた問いは「決定」と出て、送る対象から外れる
- 文字はすべて textContent で入る。HTMLは書けない（`info` の改行は `\n`）。JSON中の `<` は `\u003c` にする
- 画像はページと一緒に公開するファイル（`img/…`）を相対パスで指す

### 本文の部品

| 部品 | 書き方 | 使う場面 |
|---|---|---|
| 表 | `<div class="scroll"><table>…</table></div>` | 短い列が4つ以下 |
| 縦並びの表 | `<table class="stack">` | 列が5つ以上か長い。スマホで1行ずつ縦に並ぶ |
| カード | `<div class="cards"><div class="card"><h3>…</h3><p>…</p></div>…</div>` | 同じ重さの事柄を並べる |
| 棒 | `<div class="bar"><span>名前</span><span><i style="width:40%"></i></span><span>値</span></div>` | 数の比べ。表と二重に出さない |
| 手順 | `<ol class="steps"><li><b>1. 見出し</b>説明</li>…</ol>` | 順番のある流れ |
| 注意の枠 | `<div class="callout">…</div>` | 未確認のこと、気をつけること |
| 図 | `<figure><img src="img/…" alt="…"><figcaption>…</figcaption></figure>` | 画面写真・図 |
| 開いて読む | `<details><summary>…</summary>…</details>` | ふだんは閉じておく補足 |
| 薄い地の節 | `<section class="zone">` | 節を区切って目立たせる |

節が4つ以上あると、節へのリンクの列が自動で出る。

## 新しく作る

1. アーティファクトの `guide` を intent つきで呼ぶ（型が合えば型へ。合わなければ以下）
2. 作業ディレクトリを作り、`assets/template.html` を `index.html` としてコピーする。画像は同じディレクトリの `img/` に置く
3. 差し込みを埋める
4. 確かめる: `node ${CLAUDE_SKILL_DIR}/scripts/check_page.mjs <dir>/index.html`
   - 差し込みの残り、問いのJSON、画像の有無、390px/1280px・明暗の4通りでの横はみ出しとエラー、選んだ内容が送る文に入るかを見る
   - `OK` になるまで直し、出力されたスクリーンショットを1枚は見る。終了コード2（ブラウザが無い）なら、描画を確かめていないことを報告に書く
5. 公開する: `publish_files`（`title`・`icon` つき。画像も一緒に）。files ツールが無い環境では `publish_version` に `index.html` の中身を渡す
6. 公開結果の `version` で `declare_capabilities` に `{"room":{}}` を渡す。これが無いと送るボタンが出ない
7. 何のページかを1文で言い、URLを渡す

## 直す

- 中身の直し: `read_artifact` → `edit_version`。直すのは問いのJSONか該当する節だけで、CSSとスクリプトには触らない。`claude:search` が嘘になったら最後に直す
- 送られてきた選択: 決まった問いに `decided` を足して公開し直し、その選択に沿って作業を進める
- `edit_version` でも `publish_files` での公開し直しでも宣言は引き継がれるので、`declare_capabilities` は初回だけでよい。結果の `capabilities` に `room` が無ければ宣言し直す
- `edit_version` の後、作業ディレクトリの `index.html` は古い。ファイルから公開し直す前に `read_artifact` で取り直す
- `<meta name="generator" content="artifact-page">` が無いページは、この型で作っていない。頼まれない限り型へ作り直さない

## 送るボタンが出ないとき

ボタンが出ないとき、ページの「文をコピー」の上の行に理由が出る。理由ごとの意味と直し方:

| 出る理由（`canSendToClaudeSession` の値） | 意味 | 直し方 |
|---|---|---|
| 送る機能（room）が宣言されていない | `claude.use("room")` が null | `declare_capabilities` に `{"room":{}}` を渡す |
| 会話の横で開いていない（`no_session`） | ページを単独で開いている | 会話の横で開き直す。ページの不具合ではない |
| このブラウザでは送れない（`unsupported`） | クリックを証明できないブラウザ | 「文をコピー」で貼る |
| この画面では送れない（`off`）、または英字の値 | この表示では送る機能が無いか、型が知らない値 | 値を控えてテンプレートの `OK` と `WHY` を見直す |
| 押したら「送れなかった」と出る | `sendToClaudeSession` が拒否された（`claude_unavailable`・`rate_limited` など） | 少し待って押し直す。続くなら「文をコピー」で貼り、拒否の値を `catch` で表示するようテンプレートを直す |

## 不満が出たとき

| 不満 | 直す所 |
|---|---|
| 文言・数字・並べる順など、そのページの中身 | そのページだけ |
| 色・文字の大きさ・押しにくさ・送り方・足りない部品など、どのページでも起きること | そのページ＋`assets/template.html`。必要なら `scripts/check_page.mjs` と下の決めごとも |
| 前に作ったページ | 頼まれたときだけ |

- 型を直したら、見本を埋めて `check_page.mjs` を通してから dotfiles リポジトリのPRにする。決めごとに1行足す（何を・なぜ）
- dotfiles に書き込めない環境（claude.ai のチャット等）では、直すべき差分を返答に書き、dotfiles で直すよう伝える

## 決めごと

- 結論は帯の1行目に書く。読み手は冒頭しか読まない前提で組む
- 問いはおすすめを選んだ状態で出す。変えたい所だけ押せば済むようにする
- 送るボタンは既定で「チャット欄に入れる」（`deliver:"stage"`）。ユーザーが一言足して自分で送信できる。ページ横に会話が無く即時送信しか通らない環境（`available_if_summoned`）だけ `send` にする
- 送るボタンが使えないときに備え、同じ内容をコピーできる文を常に出す
- 送るデータは4KiBまでなので、「ほかに直したいこと」は600字で切る
- 値はすべて textContent で入れる。ページに書いた文字がHTMLとして動かないようにする
- 色は `<style id="theme">` だけで替わるようにし、部品と並びは替えない
- スマホ（390px）で横にはみ出さない。押せる所は44px以上
