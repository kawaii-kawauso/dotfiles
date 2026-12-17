# viewer 仕様

`today-todo/todo-YYYY-MM-DD.md` をカンバン表示するローカルビューア（`server.js` がAPIと `index.html` を配信）。
基本仕様（列・カードの解釈、`data/` の保存形式、ポート）は `README.md` を参照。本書は受け入れ条件（AC）を置く。
ACのIDは導入したchangeの項目ID（`docs/changes/v0.10.0-feat-uiux-brushup-20260924/proposal.md`）に揃える。

対象環境はデスクトップ幅（1024px以上）。ただし400%ズーム相当（幅320px）でも横スクロールなしでボードを使える（AC-UX3-1）。
スマホ向けの最適化は対象外。

## 1. サーバー

### 1.1 起動設定

- AC-SRV-CFG-1: 環境変数 `VIEWER_PORT`・`VIEWER_TODO_DIR`・`VIEWER_DATA_DIR` で、ポート・todoファイルの置き場・
  `data/` の置き場を上書きできる。未指定時の既定値は従来どおり（3131 / `viewer/` の親ディレクトリ / `viewer/data`）。
  プロジェクト解決の基準（`PROJECTS_ROOT`）は `TODO_DIR` の親ディレクトリとする。
- AC-SRV-CFG-2: `VIEWER_CLAUDE_JOBS_DIR` でClaude Codeのジョブの置き場（既定 `~/.claude/jobs`）を、`VIEWER_STOP_SETTLE_MS` で
  `claude stop` の後に `--resume` まで待つ時間（既定3000ms。AC-CC2-2）を上書きできる（テスト用）。

### 1.1a 外部からの要求の拒否（SEC）

- AC-SEC-SRV-1: サーバーは `127.0.0.1` だけで待ち受ける。
- AC-SEC-SRV-2: `Host` ヘッダーが `localhost:<PORT>`・`127.0.0.1:<PORT>`・`[::1]:<PORT>` 以外の要求は403。GET 以外で `Origin` が
  同じ3つ以外を指すものも403。GET 以外で `Content-Type` が `application/json` でないものは415（添付の `/api/attachments`・
  `/api/inbox/attachments` は対象外）。
- AC-SEC-SRV-3: JSON 本文が1MBを超えたら413、JSON として読めないかオブジェクトでなければ400。処理中の想定外の例外は500を返し、
  サーバーは止まらない。
- AC-SEC-SRV-4: 列名・カード見出しから作業ディレクトリを決めるとき、`/`・`\`・`.`・`..` を含む値では `PROJECTS_ROOT` の外を指さない
  （起動・backlog への追加・プロジェクト説明の探索のいずれも、該当ディレクトリなしとして扱う）。
- AC-SEC-SRV-5: 静的配信は `/`・`/index.html`・`/costs`・`/costs.html` と、`static/` 直下の `.js`・`.css`（`/static/<名前>`）だけで、それ以外のパスは404。

### 1.1b 記録の保全とCLIの版（DI）

- AC-DI-SRV-1: `data/` の記録（セッション・コメント・並び順・Inbox・お気に入り・チャット等）がJSONとして読めないとき、空として扱い、
  元のファイルを `<名前>.broken-<時刻>` に退避して、`/api/board` の `dataWarnings`（`{ file, movedTo, at }` の配列、直近20件）に載せる。
  画面は未表示の警告をトーストで出す。`~/.claude` 配下など viewer 外のファイルは退避しない。
- AC-DI-SRV-2: `data/` の記録と todo・backlog の書き込みは、同じディレクトリの一時ファイルに書いてから置き換える。
- AC-DI-SRV-3: 起動時に `claude --version` を取り、`/api/board` の `claudeCli`（`{ version, tested }`）で返す。`tested` は実機確認した版。
  画面は `version` が `tested` と違うとき、その版につき一度だけトーストで知らせる。`VIEWER_CLI_VERSION_CHECK=0` で取得しない（テスト用）。

### 1.1c 日をまたいだ引き継ぎ（CO）

- AC-CO-SRV-1: `GET /api/board` でその日のファイルの `sessions-*.json`・`comments-*.json` がまだ無いとき、直近14ファイル分の前日以前の記録から、
  ボードにあるカードの記録を新しい順に一度だけ引き継ぐ。その日の記録ができた後は引き継がない（その日に閉じたセッションや消したコメントを戻さない）。
- AC-CO-SRV-2: 見出しを直してカードIDが変わったとき、いまのボードに無い旧カードのうち、同じ列でタスクの `#N` が重なるものが1つだけなら、
  そのセッション・コメント・印を新しいカードIDへ付け替える。判定には `data/card-index.json`（カードID→列名と `#N`、直近2000件）を使う。
- AC-CO-SRV-3: `POST /api/card-marks` `{ groupId, status?, starred? }` はカードの印を `data/card-marks.json` に保存する。`status` は `today`・`hold`・`''`（外す）、
  `starred` は真偽値。印が無くなったカードは記録から消す。不正な値は400。`/api/board` はボードにあるカードの印を `cardMarks` で返す。

### 1.2 セッション起動の二重防止（H1）

- AC-H1-SRV-1: `POST /api/session/launch` の処理中（`claude --bg` の完了待ち中）に、同じ `file` と `groupId` の
  組への要求が届いた場合、`claude` を起動せず `409 { "error": "launch in progress" }` を返す。
- AC-H1-SRV-2: 処理の成功・失敗（400/500を含む）いずれの場合も、応答後にはロックが解放され、次の要求を受け付ける。
- AC-H1-SRV-3: 別の `groupId`（または別の `file`）への要求はロックの影響を受けない。
- AC-NS-SRV-1: `POST /api/session/launch` に `"newSession": true` を付けると、カードに紐付く既存セッションの状態に関わらず
  （稼働中・入力待ちでも）`claude stop`・`--resume` をせず新規セッションとして起動し、`data/sessions-*.json` の該当カードの現在のジョブを新しいジョブにする。
  それまでのジョブは停止せず、カードのセッションとして残す（AC-SH-SRV-1）。
- AC-SH-SRV-1: カードは複数のセッションを並行して持つ。`data/sessions-*.json` のカードのエントリは最後に起動したもの（現在のセッション）と、
  それ以外のセッションを起動の古い順に並べた `history` からなり、`history` のセッションも現在のセッションと同じく返信・停止・分岐の対象になる（AC-MT-SRV-1〜3）。
  New Session（AC-NS-SRV-1）と分岐（AC-BR-SRV-2）でカードのジョブを差し替えるとき、差し替え前のエントリ（`history`・`notifiedAt` を除く）を
  そのカードの `history`（古い順）に積み、新しいエントリへ引き継ぐ。`transcriptPath` が未記録ならその時点の所在を控える。返信のコピー（AC-CC2-2）は
  同じ会話の継続なので積まない。`/api/sessions`・`/api/board` のセッション情報は、記録があれば `launchedAt` を、`history` があるとき（`launchedAt` 未記録なら `null`）と、各要素に `jobId`・`state` 等
  （現行と同じ形）と `launchedAt` を持つ `history` を含める。`GET /api/session/transcript` は `history` のジョブの控えた `transcriptPath` も探す。
- AC-MT-SRV-1: `POST /api/session/launch` は任意で `jobId` を受け取り、`newSession` でないときはカードのセッション（現在＋`history`）のうちそのジョブへ返信する
  （AC-CC2-2と同じ扱い。省略時は現在のセッション）。カードのセッションに無い `jobId` は `409 { "error": "session changed" }`。返信でCLIが別jobIdのコピーを起動したときは、
  そのセッションの記録（現在なら現在、`history` の要素ならその要素）を同じ位置のまま新しいjobIdに置き換える（積まない）。
- AC-MT-SRV-2: `POST /api/session/close` `{ "file", "groupId", "jobId" }` は、カードのセッションのうち `jobId` のものを `claude stop`（失敗は無視。`claude rm` はしない）したうえで
  カードから外し、`200 {}` を返す。現在のセッションを外したときは `history` の最後の要素を現在のセッションにし、セッションが無くなればカードのエントリを消す。
  カードのセッションに無い `jobId` は404、不正な入力は400。外したジョブはセッション一覧（AC-SL-SRV-1）にはカードに紐付かないジョブとして残る。
- AC-MT-SRV-3: `POST /api/session/branch`（AC-BR-SRV-2）の分岐元・`POST /api/session/cancel`（AC-UN-SRV-1）の対象は、カードのセッション（現在＋`history`）のどれでもよい。

### 1.3 メモのみの保存（C3）

- AC-C3-SRV-1: `POST /api/comments` はコメントを保存するだけで、セッションを起動しない（従来仕様の維持）。
- AC-UN-SRV-1: `POST /api/session/cancel`（`{ file, groupId, at, jobId? }`）は送信の取り消し。`jobId` があり、それがそのカードのセッション（現在＋`history`。AC-MT-SRV-3）に無ければ
  `409 { error: "session changed" }` を返し何もしない。あれば `claude stop <jobId>` を実行する（`claude rm` はしない。ログを残すため）。
  続けて comments の同カードから `at` が一致する1件を削除し `200 { comments, stopped }` を返す（一致が無くても200、`stopped` は停止したか）。不正な入力は400。

### 1.4 更新検知と読み込み失敗（F4・F6）

- AC-F6-SRV-1: `GET /api/board/version?file=<todoファイル名>` は `200 { "mtimeMs": <todoファイルの更新時刻ms> }` を返す。
  不正なファイル名は400、存在しないファイルは404（`/api/board` と同じ）。
- AC-F6-SRV-2: `GET /api/board` の応答に `mtimeMs`（同上）を含める。
- AC-F4-SRV-1: `GET /api/board` で todo.md の読み込み・解析中に例外が起きた場合、プロセスを落とさず
  `500 { "error": "parse failed", "detail": <メッセージ> }` を返す。400/404 の応答（`error` フィールド）は従来どおり。

### 1.5 Claude Codeのmodel/effort（MS）

- AC-MS-SRV-1: `GET /api/claude-settings` は `200 { "global": { "model", "effortLevel", "modelSettings" }, "override": { "model", "effort" } }`
  を返す。`global` は `~/.claude/settings.json`（環境変数 `VIEWER_CLAUDE_SETTINGS` で上書き可）の値で、読めなければ `null`。
  viewerはこのファイルを書き換えない。`override` の未設定項目は空文字。
- AC-MS-SRV-2: `POST /api/claude-settings` `{ "model", "effort" }` は `data/launch-settings.json` に保存し、保存後の `override` を返す。
  空文字は未設定を表す。`model` は `^[A-Za-z0-9][A-Za-z0-9._\[\]-]{0,63}$`（先頭英数字）、`effort` は `low|medium|high|xhigh|max` 以外なら400。
- AC-MS-SRV-3: `POST /api/session/launch` は新規起動のときだけ `override` の設定済み項目を `--model <model>`・`--effort <effort>` として
  `claude --bg` に渡す。未設定の項目のフラグは付けない。既存ジョブへの返信（AC-CC2-2）には付けない
  （CLIは登録済みのbgセッションの `--resume` にプロンプト以外の引数があると、別jobIdのコピーを起動するため）。
  返信のジョブはCLIが保存した元の `-n`・model・effort・permission-modeのまま動く。
  ジョブが削除済みで控えたtranscriptから再開するとき（AC-CC2-2）と分岐（AC-BR-SRV-3）は、CLIに保存済みのオプションが無いため付ける。
- AC-MS-SRV-4: `POST /api/session/launch`・`POST /api/session/branch` は任意で `model`・`effort`（文字列）を受け取り、渡された項目は
  AC-MS-SRV-3で付けるフラグの値として `override` より優先する（空文字はその項目のフラグを付けない）。検証はAC-MS-SRV-2と同じで、不正なら400。
  既存ジョブへの返信（AC-CC2-2の `blocked`・`done`・`failed`）には従来どおり付けない。

### 1.6 トークンのAPI換算コスト（CO）

コストはAnthropic API公開単価で換算した概算（USD）であり、実請求額ではない。集計元は Claude Code の transcript
（`~/.claude/projects/**/*.jsonl`、環境変数 `VIEWER_CLAUDE_PROJECTS_DIR` で上書き可）の各応答の `message.usage`。

- AC-CO-SRV-1: 1応答のコストは `入力×in + 出力×out + キャッシュ読込×read + キャッシュ書込5m×in×1.25 + キャッシュ書込1h×in×2`
  （単価はUSD/MTok、`server.js` の単価表）。`usage.speed` が `fast` なら2倍。`cache_creation` の内訳が無い場合は
  `cache_creation_input_tokens` を5mとして扱う。単価表に無いモデルは金額に含めず、トークン数だけ `unpricedTokens` に数える。
  `<synthetic>` は対象外。
- AC-CO-SRV-2: 同じ `message.id` の応答は（ファイルをまたいでも）1回だけ数える。
- AC-CO-SRV-3: `GET /api/costs/monthly` は `200 { "months": [{ "month": "YYYY-MM", "usd", "tokens", "unpricedTokens",
  "byModel": [{ "model", "usd", "tokens" }] }] }` を新しい月から返す。月は応答の `timestamp` をサーバーのローカル時刻で区切る。
  対象は集計元配下の全transcript（サブエージェント分を含む）。
- AC-CO-SRV-4: `GET /api/costs/cards?file=<todoファイル名>` は `200 { "cards": { "<groupId>": { "usd", "tokens", "unpricedTokens" } } }`
  を返す。対象は `data/sessions-*.json` でカードに紐付くジョブの transcript（`linkScanPath`）と、その `subagents/` 配下。
  transcriptをたどれないカードは含めない。不正なファイル名は400。
- AC-CO-SRV-5: `GET /api/sessions`・`GET /api/costs/cards` でジョブの `linkScanPath` を読めたときは、sessionsの該当エントリに
  `transcriptPath` として保存する。
  ジョブが削除された後は `transcriptPath` から集計する（削除前に一度も集計されなかったカードは対象外）。
- AC-CO-SRV-6: `GET /api/costs/done-cards` は `200 { "cards": [{ "file", "groupId", "column", "title", "usd", "tokens", "unpricedTokens" }] }` を返す。
  対象は全todoファイルの完了カード（全タスクが `- [x]`）のうち、AC-CO-SRV-4でコストを集計できたもの。並びはtodoファイルの新しい順、同じファイル内は `usd` の大きい順。

### 1.7 セッション一覧（SL）

- AC-SL-SRV-1: `GET /api/sessions/all` は `200 { "sessions": [{ "jobId", "name", "cwd", "launchedAt", "state", "tempo", "detail", "updatedAt", "questions", "card" }], "defaultCwd" }`
  を `launchedAt` の新しい順で返す（`defaultCwd` はプロジェクトルート＝todoディレクトリの親）。対象はClaude Codeのジョブディレクトリ（`~/.claude/jobs`、`VIEWER_CLAUDE_JOBS_DIR` で上書き可）にある全ジョブ
  （`claude rm` されていないbgジョブ。viewer外で起動したもの・完了済みを含む。state.jsonに `createdAt` の無いものはCLIのジョブでないため除く）と、`data/sessions-*.json` に記録されたがジョブが消えたもの（`state: "unknown"`）。
  `name`・`cwd`・`launchedAt`（`createdAt`）はstate.jsonの値、`state` 以降はAC-H5相当の `sessionInfoFor` と同じ値で、`state` はAC-JS-SRV-1で正規化した値。
  `card` はそのジョブをセッション（現在＋`history`）として紐付けたカード `{ "file", "groupId", "name" }`（`data/sessions-*.json`。無ければ `null`）。
- AC-SL-SRV-2: `POST /api/sessions/create` `{ "cwd", "name"?, "text", "model"?, "effort"? }` は、`cwd` がAC-WT-SRV-2で信頼設定できるディレクトリ
  （プロジェクトルート配下の実在ディレクトリ）でなければ400、`text` が空なら400。`claude --bg <AC-MS-SRV-3・4と同じmodel/effort指定> -n <name（空なら text の先頭60文字）> -- <text>`
  を `cwd` で実行し、`200 { "jobId" }` を返す。カードには紐付けない。起動失敗はAC-WT-SRV-1と同じ形で返す。
- AC-SL-SRV-3: `POST /api/sessions/reply` `{ "jobId", "text" }` は、ジョブが無ければ404、カードに紐付いたジョブ（AC-SL-SRV-1の `card`）は409（カード詳細から返信する）。
  他はAC-SK-SRV-4と同じく扱う（起動ディレクトリはstate.jsonの `cwd`）。スキル作成セッション（`data/skill-sessions.json`）のjobIdが変わった場合はその記録も置き換える。
- AC-SL-SRV-4: `POST /api/sessions/stop` `{ "jobId" }` は `claude stop <jobId>` を、`POST /api/sessions/delete` `{ "jobId" }` は `claude stop` → `claude rm <jobId>` を実行して
  `200 {}` を返す（CLIの失敗は無視）。jobIdが `[0-9a-f-]+` でなければ400。`data/sessions-*.json`・`data/skill-sessions.json` の記録は変更しない。

### 1.7a ジョブの状態の判定（JS）

`~/.claude/jobs/<jobId>/state.json` はClaude Codeの非公開の内部形式で、`state` だけではAskUserQuestionの回答待ちなどを判別できない。

- AC-JS-SRV-1: viewerはstate.jsonを次の順で `working`（稼働中）・`blocked`（入力待ち）・`done`（完了）・`failed`（失敗）のどれかに正規化し、
  セッションの状態（`/api/sessions`・`/api/board`・`/api/sessions/all`）、返信の可否（AC-CC2-2）、選択肢の表示（AC-CC3-1）のすべてで使う。
  1. `tempo` が `blocked`、または `needs` が空でない → `blocked`（CLI 2.1.291ではAskUserQuestionの回答待ちが `state: "working"` のまま `tempo: "blocked"` になる）
  2. `state` が `working`・`running`・`starting`・`resuming`・`crashed` → `working`（`running`＋`tempo: "idle"` はターンの途中でバックグラウンドのコマンドを待っている間にも出るため、入力待ちとは扱わない）
  3. `state` が `failed`・`error` → `failed`、`stopped` → `done`
  4. それ以外は `state` の値のまま
- AC-CC2-3: `GET /api/sessions`・`GET /api/board` はカードにコメントを自動追加しない（セッションの経過はカード詳細のセッションログで見る。AC-CSL-1）。

### 1.8 レート制限の使用率（RL）

5h/7dの使用率はClaude Codeがステータスラインのstdinにだけ渡す値のため、ステータスライン（`self-work/statusline`）が
`~/.cache/claude-statusline/rate-limits.json`（環境変数 `VIEWER_RATE_LIMITS_PATH` で上書き可）へ書き出したものを読む。
viewerはこのファイルを書き換えない。

- AC-RL-SRV-1: `GET /api/rate-limits` は `200 { "rateLimits": { "fiveHour", "sevenDay", "capturedAt" } }` を返す。
  `fiveHour`・`sevenDay` は `{ "usedPercentage", "resetsAt" }`（`resetsAt` はUNIX秒）または `null`、`capturedAt` は書き出し時刻（ISO 8601）。
  ファイルが無い・読めない場合は `{ "rateLimits": null }`。

### 1.9 セッション分岐（BR）

会話の任意の時点までの履歴を引き継いだ新しいセッションを作る。Claude Code公式の `--fork-session` は会話全体の複製しかできないため、
transcriptの `parentUuid` をたどった部分履歴を新しいセッションIDのtranscriptとして書き出し、それを `--resume` する。

- AC-BR-SRV-1: `GET /api/session/transcript` の各エントリに、元の行の `uuid`（無ければ `null`）を含める。
- AC-SLG-SRV-1: `GET /api/session/transcript` の `tool_result` エントリに、`tool_use_id` が一致する `tool_use` のツール名を `name` として含める（無ければ `null`）。
- AC-BR-SRV-2: `POST /api/session/branch` `{ "file", "groupId", "columnName", "groupTitle", "uuid", "text", "jobId"? }` は、カードに紐付くジョブ（`jobId` を付けたときは現在または `history` のうちそのジョブ）の
  transcript（`linkScanPath`、無ければ `transcriptPath`）から、`uuid` の行を起点に `parentUuid` を根までたどった行だけを元の順序で取り出し、
  `sessionId` を新しいUUIDに置き換えて同じディレクトリの `<新UUID>.jsonl` に書き出す。元のtranscriptは変更しない。
  ジョブが削除済みでも、sessionsに控えた `transcriptPath` があればそれを使う。
- AC-BR-SRV-3: 書き出し後、最後の行の `cwd` で `claude --bg <model/effort指定> --resume <新UUID> -n <名前> <指示>` を実行し（指示の文面は
  `/api/session/launch` の新規起動と同じ形式。新UUIDはCLIに未登録なのでフラグを付けてもコピーにならない）、`data/sessions-*.json` の該当カードを新しいジョブ `{ "jobId", "name", "launchedAt", "branchedFrom": { "jobId", "uuid" } }`
  に置き換えて `200 { "launched": true, "jobId", "sessionId" }` を返す。起動後、元のジョブが `blocked`・`done`・`failed`（AC-JS-SRV-1）なら
  `claude stop` する（入力待ちのまま残さないため。`claude rm` はせず、セッション一覧から元の会話を見られるようにする。失敗は無視）。
- AC-BR-SRV-5: `/api/session/launch`・`/api/session/branch` は、`claude` の完了を待った後に `data/sessions-*.json` を読み直し、該当カードのエントリだけを
  書き換える（待っている間に別カードの起動やポーリングが書いた内容を消さない）。
- AC-BR-SRV-6: `claude --bg` が時間切れ（20秒）になったときは、`claude agents --json --cwd <cwd>` から、同じ名前で要求の受付以降に始まった
  backgroundジョブを探す。見つかればそのジョブをカードに紐付けて `200 { "launched": true, "jobId", "recovered": true }` を返し、
  見つからなければ従来どおり500を返す（ジョブだけが起動して紐付かないまま残るのを防ぐ）。
- AC-BR-SRV-4: 入力不正（`text` 空を含む）は400、紐付くtranscriptが無い／`uuid` が見つからない場合は404、同じカードの起動処理中は409
  （AC-H1-SRV-1のロックを共有）、`claude` の失敗は500。

### 1.10 資料プレビュー（AP）

- AC-AP-SRV-1: `GET /api/session/artifacts?jobId=<id>` は `200 { "artifacts": [{ "path", "kind", "locked", "exists" }] }` を返す。対象は
  ジョブのtranscriptとその `subagents/` 配下で、`Write`・`Edit`・`MultiEdit`・`NotebookEdit` の `tool_use` の `input.file_path`（重複なし、最後に書かれた順の新しい順）のうち、
  拡張子が `.html`/`.htm`（`kind: "html"`）、`.png`/`.jpg`/`.jpeg`/`.gif`/`.webp`/`.svg`（`"image"`）、`.md`（`"markdown"`）のもの。
  ファイル名が `.env` で始まる、またはパスに `secret`・`credential`（大文字小文字無視）を含むものは `locked: true`。jobIdが不正なら400、transcriptが無ければ404。
  この節と `GET /api/session/transcript` のtranscriptは、ジョブの `linkScanPath`、ジョブが削除済みならsessionsに控えた `transcriptPath`（AC-CO-SRV-5）を使う。
- AC-AP-SRV-2: `GET /api/session/artifact?jobId=<id>&path=<絶対パス>` は、AC-AP-SRV-1の一覧に載り `locked` でない実在ファイルだけを拡張子に応じた
  `Content-Type` で返す。それ以外は403（ロック・一覧外）または404（ファイルが無い）。HTML・SVGには `Content-Security-Policy: sandbox` を付け、viewerのオリジンで
  スクリプトを実行させない。

### 1.10a セッションの変更の要約（CHG）

- AC-CHG-SRV-1: `GET /api/session/changes?jobId=<id>` は、そのセッション（サブエージェントを含む）が Write・Edit・MultiEdit・NotebookEdit した
  ファイルのうち `PROJECTS_ROOT` 配下で秘匿名でないものを、`{ files: [{ path, repo, status, added, deleted }] }` で返す。`status` は git の作業ツリーの状態
  （`modified`・`added`・`untracked`・`deleted`・`unchanged`）、`added`・`deleted` は HEAD からの行数（未追跡のファイルは全行を追加、バイナリは `null`）。
  git 管理外のファイルは `repo: null`。不正な jobId は400、transcript が無ければ404。
- AC-CHG-1: カード詳細のセッション欄に、選んだセッションの変更を「変更 Nファイル（+A −D）」の折りたたみで出し、開くとファイルごとの状態と増減を並べる。
  変更が無く書いたファイルがすべてコミット済みなら「書いた Nファイルはすべてコミット済み」。書いたファイルが無ければ出さない。
- AC-CHG-2: 依頼・返信・分岐の送信が成功したら、5秒ごとの取得を待たずに1秒おきに5回セッションの状態を取り直す。

### 1.11 ドキュメント表示（DV）

- AC-DV-SRV-1: `GET /api/doc?path=<絶対パス>` は、symlink解決後のパスが `PROJECTS_ROOT` 配下にある実在のファイルを、`.md` なら
  `200 text/markdown; charset=utf-8`、それ以外は `200 text/plain; charset=utf-8` で返す。ファイル名が `.env` 始まり・パスに `secret`/`credential`
  を含むもの（AC-AP-SRV-1 の locked と同じ判定、大文字小文字無視）、拡張子が文書・ソースコードの許可リスト（`.md`・`.txt`・`.csv`・`.html`・
  `.js`・`.ts`・`.py`・`.sql` 等。拡張子なし・`.json`・`.pem` などは対象外）に無いもの、配下外は403、NULバイトを含むもの（バイナリ）は415、
  存在しなければ404。
- AC-DV-SRV-2: `GET /api/doc/resolve?ref=<相対パス>&base=<出典の絶対パス>` は、`base` のディレクトリから `PROJECTS_ROOT` まで1階層ずつ
  さかのぼり、各階層に `ref` を連結して最初に実在したパスを採る（`PROJECTS_ROOT` 配下のものだけ）。`200 { "path", "kind": "file" | "dir", "docs": [<絶対パス>] }`
  を返し、`docs` はファイルなら自身、ディレクトリなら配下の全拡張子のファイル（`node_modules`・`.`始まりを除き3階層まで、パス順、最大100件）。
  いずれもAC-DV-SRV-1の秘匿判定に当たるものは含めない。見つからなければ404。

- AC-DV-SRV-3: `GET /api/doc/related?path=<絶対パス>` は、`path` のディレクトリから `PROJECTS_ROOT` まで上へたどって最初に `docs/specs/` を持つ階層を
  サブプロジェクトのルートとし、`200 { "root", "docs": [<絶対パス>] }` を返す。`docs` は、`path` が `<root>/docs/changes/<name>/`
  （`docs/changes/archives/<name>/` を含む）配下ならその変更ディレクトリ配下の `.md`（AC-DV-SRV-2と同じ除外・3階層まで・パス順）、続けて
  `<root>/docs/specs/` 直下の `.md`（パス順）。symlink解決後に `PROJECTS_ROOT` 配下でなければ403、ルートが見つからなければ404。

### 1.12 添付ファイル（AT）

- AC-AT-SRV-1: `POST /api/attachments?file=<todoファイル>&groupId=<カードID>&name=<元のファイル名>` は本文（バイナリ）を
  `data/attachments/<todoファイル名(拡張子なし)>/<groupId>/<タイムスタンプ>-<ファイル名>` に保存し、`200 { "path": <絶対パス> }` を返す。
  ファイル名はパス区切り・制御文字などを `_` に置き換え、ディレクトリ外へ書き出させない。`file` が不正・`groupId` が英数字と`-_`以外・本文が空なら400、
  20MBを超えたら413。

### 1.13 未信頼ワークスペース（WT）

- AC-WT-SRV-1: `POST /api/session/launch`・`POST /api/session/branch` で `claude --bg` が stderr に `Workspace not trusted` を出して失敗した場合、
  500ではなく `403 { "error": "workspace not trusted", "cwd": "<起動ディレクトリ>" }` を返す。
- AC-WT-SRV-2: `POST /api/workspace/trust` に `{ "cwd": "<絶対パス>" }` を送ると、Claude Codeの設定ファイル（既定 `~/.claude.json`、
  環境変数 `VIEWER_CLAUDE_CONFIG` で上書き可）の `projects["<cwd>"].hasTrustDialogAccepted` を `true` にして `200 { "trusted": true }` を返す。
  他のキーは保持する。`cwd` が `PROJECTS_ROOT` 配下の実在ディレクトリ（またはAC-SK-SRV-2の起動ディレクトリ）でなければ400で、設定ファイルを変更しない。
  この設定ファイルはClaude Codeの非公開の内部形式のため、CLIの更新で効かなくなりうる（その場合もAC-WT-1の手動手順は有効）。

### 1.14 列のbacklog同期（CS）

- AC-CS-SRV-1: `POST /api/board/sync-column`（`{ "file", "column" }`）は、`PROJECTS_ROOT/<column>` 配下の `docs/tasks/backlog.md`
  （深さ6まで、`node_modules`・`.git`・`archives`・`.claude`（worktree の作業用コピー）は除外）から、todo-import skill と同じ規則でtodoファイルの `## <column>` 節だけを書き換え、
  `200 { "items": <未完了項目数> }` を返す。他の節は変更しない。節が無ければ末尾に追加する。
- AC-CS-SRV-2: 既存行と同じ項目（notion page_id が一致、または既存行の本文が backlog 項目の1行目で始まる）は番号を引き継ぎ、backlog側の見出しが変わっていれば
  新しいカード（`### <プロジェクト名> ▸ <見出し>`）へ移す。backlog側で完了なら `- [x]` にし、既存行が `- [x]` なら backlog 側が未完了でも戻さない。
- AC-CS-SRV-6: どの backlog 項目とも突き合わなかった未完了の既存行のうち、末尾が ` → <path>/docs/tasks/backlog.md`（相対パスは列ディレクトリ基準）のものは、
  その backlog.md に同じ項目（notion page_id 一致、または本文の前方一致）の未完了行が無ければ出力から消す（文言の書き換え・別 backlog への移動で残る旧行）。
  パスが同期対象の backlog.md なら突き合わなかった時点で消す。末尾に backlog パスの無い行と `- [x]` 行は元のカードに残す。
  チェックボックスの無い行で末尾が ` → <path>/docs/tasks/backlog.md` のもの（継続行が単独の行として転記された残骸）も消す。
- AC-CS-SRV-3: 番号は backlog 行の `#N` をそのまま使う。無ければ突き合った既存行の番号を引き継ぎ、それも無ければ、同じプロジェクトの既存番号の最大値とその backlog.md 内の `#N` の最大値（完了済みを含む）の大きいほう+1（backlog.md には書き戻さない。完了済みの `#N` と重ねないため）。
- AC-CS-SRV-4: `file` が不正なら400、todoファイルが無い・列名のディレクトリが無いなら404。列名に `/` や `..` を含む場合は400。
- AC-CS-SRV-5: 状態見出し（`進行中`・`未着手`・`保留`・`完了` で始まる `##`/`###`）はカード名の見出し文脈にしない。配下に `###` があればそれを、無ければプロジェクト名のみをカード名にする。
  インデントされた子の `- [ ]`/`- [x]` は親の継続行に含めず、独立した項目として同じカードに並べる。
  `<!--` で始まる行（前後の空白は無視）は継続行に含めず、直前の項目の継続をそこで終える（テンプレートのコメントが本文に混ざらないようにするため）。
- AC-CS-SRV-7: 出力する行は必ず `- [ ]`/`- [x]` で始め、継続行は空白でつないで親の行に入れる。本文中の相対リンク `](<相対パス>)` は
  転記元 backlog.md のディレクトリを基準に絶対パスへ変換して書く（todo ファイルの位置からは相対パスが解決できないため）。
  既存行・backlog 項目の突き合わせ（AC-CS-SRV-2・6、AC-CB-SRV-1・4）は、backlog 側の相対リンクを同じく絶対パスへ変換してから比べる。
- AC-CS-CLI-1: `node server.js sync-column <file> <column>` は HTTP サーバーを起動せずに AC-CS-SRV-1〜3・5〜7 と同じ同期を行い、未完了項目数を標準出力に1行出して終了コード0で終了する。
  AC-CS-SRV-4 で400・404になる入力では、理由を標準エラーに出して終了コード1で終了し、todoファイルを変更しない。
- AC-CS-SRV-8: 同期対象の backlog.md のうち、出力するカードが1枚も無いプロジェクト（未完了0件で `- [x]` 行も残らない）は、
  見出し `### <プロジェクト名>` だけを出力する。ボードは行を持たない `###` 見出しも0件のカードとして表示する（タスク0件のカードは完了扱い）。

### 1.15 チェックの書き戻し（CB）

- AC-CB-SRV-1: `POST /api/checkbox` は todoファイルの行を切り替えたうえで、行末に埋め込まれた `→ <絶対パス>/docs/tasks/backlog.md` の該当行
  （本文の前方一致で1件に絞れた場合のみ）も同じ状態にし、`sourceUpdated: true` を返す。「+」でのタスク・カード追加の書き込み先も同じ `docs/tasks/backlog.md`。
- AC-CB-SRV-2: 「+」での追加の書き込み先は対象ディレクトリ直下の `docs/tasks/backlog.md`、無ければ配下を AC-CS-SRV と同じ範囲で探した `backlog.md`。
  候補が1件ならそこへ書く。カード追加で候補が複数なら `backlogPath`（候補のいずれか）を必須とし、新規カード追加ダイアログは
  候補が複数の列でだけ「書き込み先」の選択欄を出す（`GET /api/backlog-targets?column=` が候補を返す）。候補0件は400。
  `GET /api/backlog-targets` は候補 `targets`（絶対パス）と同じ順の表示名 `labels`（列ディレクトリから見た `docs/tasks/backlog.md` の親ディレクトリの相対パス＝サブプロジェクト名。直下なら列名）を返し、
  選択欄（Inbox の「プロジェクトへ移す」も同じ）は `labels` を表示し、値には `targets` を使う。
- AC-CB-SRV-5: `POST /api/cards` に `createProject: { "subName"?: <名前> }` があれば、`PROJECTS_ROOT/<列名>[/<subName>]` に
  `PROJECTS_ROOT/_templates/dev` をコピーして SDD 構成（`docs/specs`・`docs/tasks/backlog.md`・`docs/changes`・`docs/refs`・`src`・`tests`）を作り
  （`docs/changes/<change-name>/` の雛形はコピーせず空の `docs/changes/` を置く）、その `backlog.md` の「## 完了」見出しの前（無ければ末尾）へ `#1` を振ってカードを追加する。
  列名・`subName` は英数字で始まり英数字・`.`・`_`・`-` だけからなる名前に限り、それ以外は400。作成先に `docs/tasks/backlog.md` が既にあれば409で何も書かない。
  新規カード追加ダイアログは、入力した列の書き込み先候補が0件のときだけ「新しいプロジェクトとして作る（サブプロジェクト名は任意）」欄を出し、その状態で追加すると `createProject` を付けて送る。
- AC-CB-SRV-3: 追加・編集するタスク本文の改行は空白1つにまとめ、todoファイル・backlog.md とも1行で書く。
- AC-CB-SRV-4: `POST /api/tasks/edit`（`{ file, taskId, text }` で本文差し替え、`{ file, taskId, remove: true }` で削除）は、
  todoファイルの行の `#<連番>`・出典パス・notionコメントを保ったまま本文だけを差し替える（削除なら行を消す）。
  出典の backlog.md の該当項目（AC-CB-SRV-1 と同じ突合。継続行を含む）も同じく差し替え・削除し、`sourceUpdated: true` を返す。
- AC-CB-UI-1: カード詳細のタスク行に「編集」「削除」ボタンを置く。編集は行内の入力欄（`Ctrl+Enter`で保存・`Esc`で取消）、削除は確認せずに行をその場で消し、「元に戻す」付きの通知を10秒出す。
  通知が消える（時間切れ・×）までに「元に戻す」を押さなければ削除を送信する。元に戻した場合とその間にページを離れた場合は送信しない（行は残る）。

### 1.16 スキル（SK）

- AC-SK-SRV-1: `GET /api/skills` は `200 { "skills": [{ "name", "description" }] }` を名前順で返す。対象はスキルディレクトリ
  （既定 `~/.claude/skills`、環境変数 `VIEWER_SKILLS_DIR` で上書き可）直下の `<dir>/SKILL.md` で、frontmatterの `name`（無ければディレクトリ名）と
  `description`（`|`・`>` のブロック形式は行を空白でつなぐ。無ければ空文字）を返す。`SKILL.md` の無いディレクトリと `.` で始まるディレクトリは除く。ディレクトリが無ければ空配列。
  あわせてコマンドディレクトリ（既定 `~/.claude/commands`、環境変数 `VIEWER_COMMANDS_DIR` で上書き可）直下の `*.md`（`.` で始まるものは除く）も、
  同じ規則（`name` が無ければ拡張子を除いたファイル名）で含める。スキルと同名のコマンドはスキルを優先して1件にする。
- AC-SK-SRV-2: `POST /api/skills/create` `{ "text" }` は、`claude --bg <model/effort指定（AC-MS-SRV-3のoverride）> -n "skill作成 ▸ <text先頭>" -- "/skill-creator <text>"` を
  起動ディレクトリ（既定 `~/.claude`、環境変数 `VIEWER_SKILL_CWD` で上書き可）で実行し、`data/skill-sessions.json` の先頭に
  `{ "jobId", "text", "launchedAt" }` を記録して `200 { "jobId" }` を返す。`text` が空なら400、起動失敗はAC-WT-SRV-1と同じ形で返す。
- AC-SK-SRV-3: `GET /api/skills/sessions` は `200 { "sessions": [{ "jobId", "text", "launchedAt", "state", ... }] }` を新しい順で返す（状態の項目はAC-SL-SRV-1と同じ）。
- AC-SK-SRV-4: `POST /api/skills/reply` `{ "jobId", "text" }` は記録済みのjobIdだけを受け付け（他は404）、AC-CC2-2の返信と同じく扱う：
  `working` なら起動せず `200 { "launched": false, "reason": "already-running" }`、それ以外は `claude stop` して待った後に
  `claude --bg --resume <sessionId> -- <指示>`（指示はAC-CC2-2の回答形式）を実行する。返ったjobIdが元と違えば記録をそのjobIdに置き換え、`200 { "launched": true, "jobId" }` を返す。

### 1.17 todo-import の起動（TI）

- AC-TI-SRV-1: `POST /api/todo-import` は `claude --bg <model/effort指定（AC-MS-SRV-3のoverride）> -n todo-import -- /todo-import` を `PROJECTS_ROOT` で実行し、
  `data/todo-import-session.json` に `{ "jobId", "launchedAt" }` を記録して `200 { "launched": true, "jobId" }` を返す。起動失敗はAC-WT-SRV-1と同じ形で返す。
- AC-TI-SRV-2: 記録済みのジョブの状態（AC-JS-SRV-1）が `working`・`blocked` の間は起動せず、`200 { "launched": false, "reason": "already-running", "jobId" }` を返す。
- AC-TI-SRV-3: `GET /api/todo-import` は記録済みのジョブを `200 { "session": { "jobId", "launchedAt", "state", ... } }`（状態の項目はAC-SL-SRV-1と同じ）で、記録が無ければ `200 { "session": null }` で返す。

### 1.18 列の並び順（CR）

- AC-CR-SRV-1: `GET /api/board` は `data/column-order.json`（列名の配列）の順に列を並べる。記録に無い列は元の順のまま後ろに並べる。ファイルが無い・壊れている場合は元の順。
- AC-CR-SRV-2: `POST /api/column-order` `{ "order": [<列名>] }` は文字列の配列だけを受け付け（他は400）、`data/column-order.json` に保存して `200 { "order" }` を返す。並び順は全todoファイル共通。

### 1.19 列のお気に入り（CF）

- AC-CF-SRV-1: `GET /api/board` は `data/column-favorites.json`（列名の配列）に含まれる列に `favorite: true`、それ以外に `favorite: false` を付け、
  お気に入りの列を先頭に並べる。お気に入り同士・それ以外同士の並びはAC-CR-SRV-1に従う。ファイルが無い・壊れている場合はお気に入り無し。
- AC-CF-SRV-2: `POST /api/column-favorites` `{ "name": <列名>, "favorite": <真偽値> }` は型が違えば400を返す。`favorite` が真なら列名を記録に加え、偽なら除き、
  `data/column-favorites.json` に保存して `200 { "favorites": [<列名>] }` を返す。記録は全todoファイル共通で、その日のボードに無い列の記録も消さない。

### 1.20 Inbox（IB）

- AC-IB-SRV-1: `GET /api/inbox` は `data/inbox.json` のメモを `200 { "memos": [{ "id", "text", "createdAt", "updatedAt" }] }`（`createdAt` の新しい順）で返す。ファイルが無い・壊れている場合は空配列。
  メモは todo ファイル（日付）に紐づけず、全日共通で保持する。
- AC-IB-SRV-2: `POST /api/inbox` `{ "id"?, "text" }` は、`id` が記録に無ければ作成、あれば本文を差し替えて `200 { "memo" }` を返す。
  `text` が空白だけ、または `id` が英数字と`-_`以外なら400。`id` 省略時はサーバーが採番する。
- AC-IB-SRV-3: `POST /api/inbox/delete` `{ "id" }` はメモと `data/attachments/inbox/<id>/` を消して `200 {}` を返す。記録に無い `id` は404。
- AC-IB-SRV-4: `POST /api/inbox/attachments?id=<メモID>&name=<元のファイル名>` は AC-AT-SRV-1 と同じ検証・ファイル名の置換で
  `data/attachments/inbox/<id>/<タイムスタンプ>-<ファイル名>` に保存し `200 { "path" }` を返す（メモの保存前でも受け付ける）。
- AC-IB-SRV-5: `POST /api/inbox/move` `{ "id", "column", "backlogPath"?, "title" }` はメモをプロジェクトの backlog.md へ移す。書き込み先は AC-CB-SRV-2 と同じく決め、
  候補が複数なら `backlogPath`（候補のいずれか）が必須。`title` は AC-CB-SRV-3 と同じく1行にまとめ、空なら400。次の順で書き、`200 { "backlogPath", "memoPath", "number" }` を返す。
  1. backlog.md と同じディレクトリに `inbox/<YYYYMMDD-HHmm>-<slug>/`（同名があれば `-2` から連番）を作り、メモの添付（本文中の `[添付] <data/attachments/inbox/<id>/ 配下の絶対パス>`）を
     そこへコピーし、`memo.md`（`# <title>`・本文・添付があれば `## 添付` と相対リンク）を書く。本文中の `[添付] <絶対パス>` はコピー先への相対リンクに置き換える。
  2. backlog.md の末尾に `- [ ] #<N> <title> → [memo.md](inbox/<dir>/memo.md)` を追記する（`N` の採番は `/api/tasks` と同じ。無番号運用なら付けない）。
  3. メモと `data/attachments/inbox/<id>/` を消す。todo ファイルは書き換えない（列の再取得 AC-CS-1 で取り込む）。
  記録に無い `id` は404、列のディレクトリが無い・backlog.md の候補が0件は400。

### 1.21 クイックチャット（CH）

- AC-CH-SRV-1: `GET /api/chat` は `data/chat-sessions.json` に記録したセッションを起動の古い順に
  `200 { "sessions": [{ "jobId", "cwd", "launchedAt", "state", "tempo", "detail", "updatedAt", "questions" }], "defaultCwd" }` で返す
  （`state` 以降はAC-SL-SRV-1と同じく `sessionInfoFor` の値。ジョブが消えたものは `state: "unknown"`。`defaultCwd` はAC-SL-SRV-1と同じ）。ファイルが無い・壊れている場合は空配列。
- AC-CH-SRV-2: `POST /api/sessions/create`（AC-SL-SRV-2）に `"chat": true` を付けると、起動に成功したとき `{ "jobId", "cwd", "launchedAt" }` を `data/chat-sessions.json` の末尾に追記する。
- AC-CH-SRV-3: `POST /api/sessions/reply`（AC-SL-SRV-3）で返信が別jobIdを返した場合、`data/chat-sessions.json` の該当記録の `jobId` も置き換える。
- AC-CH-SRV-4: `POST /api/chat/close` `{ "jobId" }` は、jobIdが `[0-9a-f-]+` でなければ400、記録に無ければ404。`claude stop`（失敗は無視。`claude rm` はしない）したうえで
  記録から外し `200 {}` を返す。
- AC-CT-SRV-1: `POST /api/chat/suggestions` `{ "jobId", "text", "file" }` は、チャットの発言 `text` からユーザーがやると示した作業を抜き出してタスク候補として `data/chat-suggestions.json` に保存し、`200 { "added": <件数> }` を返す。
  抜き出しは AC-SP-SRV-1 と同じ条件の `claude -p` で行い、直前の会話（そのセッションの本文の末尾6件、各500字まで）、`file` のボードの列名、同じセッションの候補（追加済み・破棄済みを含む）の題名を渡す。
  0件は正常な結果。題名が既にある候補は保存しない。列がボードに無ければ空にする。失敗・時間切れは `added: 0` とし、サーバーのログにだけ残す。型が違えば400、`jobId` がチャットの記録に無ければ404。
- AC-CT-SRV-2: `GET /api/chat` は未処理の候補を新しい順に `suggestions: [{ "id", "jobId", "title", "steps", "column" }]` として付ける。
- AC-CT-SRV-3: `POST /api/chat/suggestions/accept` `{ "id", "file", "title", "column", "backlogPath"? }` は、書き込み先を AC-CB-SRV-2 と同じく決め、AC-SP-SRV-1 の1〜3と同じ形で1件を書いて `200 { "cards", "mirroredToAggregate" }` を返す。`## 依頼文` には元の発言を書く。
  セッションは起動しない。候補が無ければ404、処理済みなら409、題名が空・書き込み先が決まらなければ400（いずれも何も書かない）。
- AC-CT-SRV-4: `POST /api/chat/suggestions/dismiss` `{ "id" }` は候補を破棄済みにして `200 {}` を返す。無ければ404、処理済みなら409。
- AC-CT-SRV-5: 返信で `jobId` が替わったら（AC-CH-SRV-3）候補の `jobId` も置き換える。AC-CH-SRV-4 で閉じたら、そのセッションの候補をすべて消す。

### 1.22 依頼文の分割（SP）

- AC-SP-SRV-1: `POST /api/cards` は入力と書き込み先の検証を終えてから、依頼文（改行を保った原文）を `claude -p`（モデルは haiku、ツール・MCP・設定ファイルなし、セッションを保存しない）に渡し、
  別々に完了できる成果物ごとの `{ "title", "steps": [] }` に分ける。成果物ごとに次を書き、`200 { "cards": [{ "number", "text" }], "split": true, "mirroredToAggregate" }` を返す。
  1. backlog.md と同じディレクトリの `inbox/<YYYYMMDD-HHmm>-<slug>/memo.md`（命名は AC-IB-SRV-5 と同じ）に `# <title>`・`## 手順`（`- [ ] <手順>` の列。手順が無ければ節ごと省く）・`## 依頼文`（原文）を書く。
  2. backlog.md の `## 完了` で始まる見出しの直前（無ければ末尾）に `### <title>` と `- [ ] #<N> <title> → [memo.md](inbox/<dir>/memo.md)` を足す。`N` は成果物の順の連番（無番号運用なら付けない）。
     `### <title>` が同じ backlog.md に既にあれば `（2）` から連番を付け、状態見出し（AC-CS-SRV-5）と紛れる題名は `「」` で囲む（同期後も1成果物が1カードに保たれるようにするため）。
  3. 当日の todo ファイルがあれば AC-CS-SRV-1 と同じ規則でその列を作り直す。
- AC-SP-SRV-2: 分割に失敗したとき（CLIのエラー、時間切れ、成果物が0件・題名が空などの不正な結果）は、依頼文を AC-CB-SRV-3 の1行にして従来の形で追加し、`"split": false` を返す。
  時間切れは既定30秒（環境変数 `VIEWER_SPLIT_TIMEOUT_MS`）。`VIEWER_SPLIT_REQUEST=0` なら分割を呼ばない。
- AC-SP-SRV-3: `GET /api/board` は、本文が `docs/tasks/inbox/<dir>/memo.md` へのリンクを持つタスクに、その `## 手順` 節のチェック行を `steps: [{ "text", "done" }]` として付ける（無ければ付けない）。
- AC-SP-SRV-4: `POST /api/steps` `{ "file", "taskId", "index", "text", "done" }` は、そのタスクの memo.md の `index` 番目の手順を書き換えて `200 { "steps" }` を返す。
  型が違えば400、タスクか memo.md が無ければ404、`index` の手順の文が `text` と違えば409（何も書かない）。パスはクライアントから受け取らない。

## 2. 画面

画面の状態は `localStorage`（キーは `viewer:` 接頭辞）とURLの `#` 以降にだけ保持し、`data/` には保存しない。ただしカードの印（ステータスと★）は AC-CO-SRV-3 で `data/` に保存する。

### 2.0 タスク本文の無害化（SEC）

- AC-SEC-UI-1: カード・列見出し・フォーカスモードでタスク本文の Markdown を描くとき、生のHTMLは文字として表示し、
  `javascript:`・`vbscript:`・`data:` のリンクはリンクにせず文字だけ出す。太字・コード・`http(s)` のリンクは従来どおり描く。
  ドキュメント表示（sandbox付きiframe）の描画は対象外。列名を埋め込む選択肢もエスケープする。

### 2.1 見た目の基盤（H3・M1・M8・L1・L2・L3・A1〜A6・UX7・SK）

- AC-A1-1: 色は `:root` の役割名変数（背景・面・線・入力枠線・文字の主/副/補助・アクセント・状態の稼働中/入力待ち/完了）で定義し、
  個別セレクタに色を直書きしない（列色の算出を除く）。ヘッダー・左パネルだけ配色を変えるカラー（AC-SK-1のConsole）は、
  同じ役割名変数をその要素で上書きして実現する。
- AC-H3-1: 情報を持つ文字（件数・日時・ラベル・補助文・ステータス）は背景に対し4.5:1以上。`--ink-faint` 相当の薄色は
  区切り線などの装飾にだけ使う。
- AC-M8-1: 入力欄と、枠線を持つボタンの枠線は背景に対し3:1以上。枠線を持たず面の色で押せることを示すボタン（`btn-secondary`・`btn-icon`等）は対象外。
- AC-M1-1: `button,input,select,textarea` はページと同じ `font-family` を継承し、入力欄の文字は13px・行間1.6。
- AC-A2-1: 文字サイズは 12/13/15/18/22px の5段階のみ。`font-family` の先頭は `"Noto Sans JP"`（Webフォントは読み込まない）。
- AC-L3-1: `text-transform: uppercase` を使わず、列名・ディレクトリ名は実表記どおりに表示する。
- AC-A3-1: ダークモードを持つ。既定は `prefers-color-scheme` に従い、ヘッダーの切替で「自動/ライト/ダーク」を選べ、選択は
  `localStorage` に保存される。`color-scheme` もテーマに連動し、ダーク時もAC-H3-1・AC-M8-1を満たす。
- AC-SK-1: 表示設定の「カラー」で Cobalt（白＋コバルト、既定）／Paper（生成り＋ティール）／Console（ヘッダー・左パネルが暗色、ボードは明色）
  ／Sticky（列の色相で塗る付箋、AC-SK-2）を選べ、選択は `localStorage`（`viewer:skin`）に保存され、`<html data-skin>` に反映される
  （保存済みの値は本体scriptより前に当てる）。テーマ（AC-A3-1）とは独立に組み合わせられ、ダーク時の地・面は Cobalt・Paper・Console で共通、
  アクセントだけカラーごとに変える。Sticky はダークでも専用の地・面を持つ。全カラー×ライト/ダークでAC-H3-1・AC-M8-1を満たす。
- AC-SK-2: Sticky のときは次のとおり表示し、他のカラーの見た目は変えない。
  - 面の明るさを「地（`--bg`）< 列・パネル < カード（`--raised`）」の順に揃える（ダークでも段差の順を保つ）。列の面は列の色相を持つ淡色にし、
    その上の文字・ピル・件数バッジも全色相でAC-H3-1を満たす。
  - 列の件数バッジ、カードの親見出し（AC-A5-1）、カード詳細・セッションログ・フォーカスモードの列名は、列の色相のピルで表示する。
    カード左の帯は出さない。
  - カード詳細は列の色相の淡色を地にし、見出しの下に完了率のバー（列の色相）を出す。タスクは1件ずつカード（`--raised`）として並べ、
    コメントは列の色相のメモとして表示する。セッションカードも列の色相の淡色を地にする。
- AC-L1-1 / AC-A4-1: 列の色（見出しの点・カード左の帯。Sticky では AC-SK-2 の面・ピル）は列名のハッシュから決まり、並び順が変わっても同じ列は同じ色。
  8色より多い色相を使う。
- AC-A4-2: 入力待ちの表示は色だけでなくアイコンと文言（「入力待ち」）を伴う。
- AC-A5-1: カードは見出し（`###` の親）を薄いサブラベル（Sticky では列の色相のピル）、本題を太字で表示する。
- AC-A6-1: 稼働中の点は控えめに脈打つ。`prefers-reduced-motion: reduce` では動かない。
- AC-BT-1: ボタンは共通の `.btn` に、サイズ（既定32px、`.btn--sm` 28px）と系統（`.btn-primary`・`.btn-secondary`・`.btn-icon`・`.chip`）の
  クラスを組み合わせて表す。系統ごとの個別クラスやID指定でボタンの見た目を書かない（トースト・メニュー項目・セッションカード・注釈の「コメント」は対象外）。
  色は役割名変数（AC-A1-1）だけで書き、全カラー×ライト/ダークで同じ規則が効く。
- AC-BT-2: 状態の表現は全系統で共通にする。focus-visible は `0 0 0 2px var(--bg), 0 0 0 4px var(--accent)` のリング、disabled は不透明度.5で
  hover しても変化しない。選択中は `aria-pressed="true"`／`aria-expanded="true"`（スターは `.is-starred`）で示し、Secondary・Icon・Chip はアクセントで強調する。
- AC-BT-3: 文言を持たないアイコンのみのボタンは、名称を `aria-label` と `data-tip`（ホバー・キーボードフォーカス時のツールチップ）の両方に持つ。
  送信系の主ボタンは送信アイコン＋短い表示（「Claude」「New Session」）とし、本来の名称（「Claudeに依頼」等）は `aria-label` に持つ。
- AC-L2-1: カード詳細のタスク追加フォームは左右に余白を持ち、入力欄・ボタンが詳細パネルの端に接しない。

### 2.2 レイアウト・ヘッダー（M2・M4・B1・B2・B3・B5・E1・CC1・UX3・VR4）

- AC-M2-1: ヘッダーの実高さをCSS変数 `--header-h` に持ち、`ResizeObserver` で更新する。sticky要素（全体コメントパネル等）の
  `top` はこの変数を使い、1024px幅・セッションチップ表示時でもヘッダーの裏に隠れない。
- AC-B1-1: 14日完了数グラフは左パネルの「今日の進捗」内、カード・タスクの進捗の下に表示する。ヘッダーはグラフ専用の段を持たない。
  グラフのクリックで日別の件数を示すポップオーバーを開く（Escとポップオーバー外クリックで閉じる）。
- AC-B2-1: 左側パネル（`#globalCommentsPanel`、`aside`）は幅320〜360pxに固定し、ボードが残りの幅を使う
  （ボードの `max-width:560px` をやめる）。左側パネルはヘッダー直下からビューポート下端までの高さでstickyに固定し、中身が溢れたらパネル内でスクロールする。
- AC-CC1-1: 左側パネルは「今日の進捗」（AC-B5-1・AC-B1-1）・「Claude の使用率」（AC-RL-1）を
  この順に見出し付きで置く領域であり、「全体コメント」「新規カード追加」はこの領域に置かない（右側`board-area`のダイアログ側に置く。
  AC-CC1-2参照）。やり取り機能そのもの（対話UI等）の実装は別変更で行う。
- AC-B3-1: ビューポート幅900px以上では、ボードの列を幅300pxで横1行に並べ、収まらない分はボード内の横スクロールで見せる。
  ボードの高さはビューポートの下端までとし、各列はその高さに収めてカードが溢れたら列の中で縦スクロールする（ページ全体は縦に伸びない）。
  900px未満では列を全幅で縦に積み、列の高さは中身なりにする。
- AC-VR4-1: ヘッダーの「セッション一覧」「コスト」「スキル」「モデル設定」「表示設定」「ショートカット」のツールボタンは、1つのツール群（`role="group"`・`aria-label="ツール"`）にまとめる。
- AC-TI-1: ヘッダーの日付・再読込の隣の「todo-import」ボタン（アイコン＋文言）でAC-TI-SRV-1を呼び、「todo-importを開始しました」（起動済みなら「todo-importは実行中です」）と通知する。
  未信頼ディレクトリはAC-WT-1の信頼確認モーダルを出し、失敗はAC-H2-2に従い通知する。ジョブが `working`・`blocked` の間はボタンに `aria-busy="true"` を付ける。
- AC-TI-3: 「todo-import」ボタンの下端にゲージを出す。`working` は流れるバー（進み具合の割合は出さない。動きを減らす設定では静止したバー）と「実行中」、
  `blocked` は赤と「回答待ち」、AC-TI-2で `done`・`failed` に変わったら緑と「完了」・赤と「失敗」をページを読み込み直すまで出す。それ以外（未実行・前回の実行結果）はゲージも文言も出さない。
- AC-TI-2: ページ読み込み時とAC-TI-1の起動後に、AC-TI-SRV-3を5秒ごとに取り、`working`・`blocked` だったジョブが `done` になったら
  ファイル一覧を取り直して最新のtodoファイルを読み込み、「todo-importが完了しました」と通知する。`blocked` になったら「todo-importが回答を待っています（セッション一覧で回答）」、
  `failed` になったら「todo-importが失敗しました」と1回ずつ通知する。ジョブが `working`・`blocked` でなくなったら取得を止める。
- AC-UX3-1: ビューポート幅900px未満では、左側パネルをボードの上に縦積みにする（AC-B2-1の幅固定・stickyを解除し、全幅で表示する）。
  幅320pxでも `document.documentElement.scrollWidth` が `clientWidth` を超えず（横スクロールが出ない）、ボードの幅が0より大きく操作できる。
- AC-B5-1: 左側パネルの「今日の進捗」は、カード単位（完了/全体）とタスク単位（完了/全体）の両方を表示する。`#status` に同じ進捗を重ねて出さない。
  ヘッダーのロゴの円環はカード単位の完了率を示す（装飾のため `aria-hidden`）。
- AC-HD-1: ヘッダーはロゴ・再読込と、設定系のツールボタン（セッション一覧・コスト・スキル・モデル設定・表示設定・ショートカット）を1段に置く。
  ツールボタンはアイコンのみで、名称を `aria-label` と、ホバー・キーボードフォーカス時のツールチップで示す。
- AC-MS-1: ヘッダーの「モデル設定」ボタンで `<dialog>` を開き、グローバル設定（model・effortLevel・モデル別effortLevel）を
  読み取り専用で表示する。同じダイアログでviewer起動分のmodel（候補: 未設定/opus/sonnet/haiku/fable、自由入力可）と
  effort（未設定/low/medium/high/xhigh/max）を選んで保存でき、保存失敗はAC-H2-2に従い通知する。
- AC-MS-2: カード詳細の入力欄とセッションログの返信欄の送信ボタンの左に、model（既定/opus/sonnet/haiku/fable）とeffort（既定/low〜max）の選択を置く。
  初期値はAC-MS-1で保存した値（自由入力のmodelは選択肢に追加して選ぶ）で、別のカードを開いたときと保存したときに初期値へ戻す。
  送信（AC-DV-6のコメント依頼はカード詳細の選択、分岐は送信した欄の選択）時に選んだ値を `model`・`effort` として渡す（AC-MS-SRV-4）。返信には反映されない。
- AC-CO-1: ヘッダーの「コスト」ボタンは、コストダッシュボード（`/costs`。サーバーは `costs.html` を返す）を同じタブで開く（新しいタブだと「← ボードに戻る」でボードのタブが増えるため）。
  ダッシュボードの見出しの上に、ボード（`/`）へ戻るリンク「← ボードに戻る」を置く。
- AC-CO-3: コストダッシュボードはAC-CO-SRV-3・AC-CO-SRV-6を読み、次を表示する。「API換算の概算であり実請求額ではない」旨を併記する。
  - 指標タイル: 今月の合計USD（前月比の増減）、前月の合計USD、完了カードの合計USDと件数。
  - 月別推移: 月ごとのUSDをモデル別に積み上げた棒グラフ（Chart.jsをCDNから読む。読めないときはグラフ欄に通知を出し、表だけ表示する）。
  - 月の選択（既定は最新月）と、その月のモデル別内訳の表（モデル・USD・トークン数）。`unpricedTokens` が1以上ならその件数を注記する。
  - 完了カードの表（日付・列・カード名・USD・トークン数）。列見出しで並べ替えでき、既定はAC-CO-SRV-6の並び。対象が無ければ「コストを集計できる完了カードはありません」と表示する。
- AC-CO-2: カード詳細のヘッダーに、そのカードのAPI換算コスト（`$x.xx`、紐付くtranscriptが無ければ非表示）を表示する。
- AC-RL-1: 左側パネルの「Claude の使用率」に5h・7dの使用率（%・バー）とリセット時刻を表示し、60秒ごとに更新する。`rateLimits` が `null`、または該当ウィンドウが
  `null` なら当該表示を出さない（両方とも出さない場合は見出しごと隠す）。`resetsAt` を過ぎた値は「リセット済み（未更新）」と表示し、%を出さない。
  `capturedAt` をtitle属性で示す（値はClaude Codeが最後に応答した時点のもの）。
- AC-SL-1: ヘッダーの「セッション一覧」ボタンで `<dialog>` を開き、左に `/api/sessions/all` の全セッションを新しい順に、状態・名前・起動日時・起動ディレクトリとともに表示する。
  カードに紐付いたセッションには「カード: <カード名>」バッジを付ける。0件なら「セッションはありません」と表示する。ダイアログを開いている間は5秒ごとに一覧と選択中のログを取り直す。
- AC-SL-2: 一覧の各行は `<button>` で、カードに紐付いたセッションは、表示中のtodoファイルのカードならそのカード詳細を、他ファイルならセッションログ（AC-H5-1と同じダイアログ。閲覧のみ）を開く。
  それ以外の行は選択して右側にログ（セッションログと同じ描画。「ここから分岐」は出さない）を表示し、返信欄の「送信」でAC-SL-SRV-3を呼ぶ。
- AC-SL-3: 選択中のセッションに「停止」「削除」ボタンを出す。削除は `confirm` で確認してからAC-SL-SRV-4を呼ぶ。停止は `working`・`blocked` のときだけ押せる。
- AC-SL-4: 一覧の上に新規作成欄（起動ディレクトリ：既定はAC-SL-SRV-1の `defaultCwd`、名前：任意、依頼文、model/effortの選択：初期値はAC-MS-2と同じ）を置き、「新規作成」でAC-SL-SRV-2を呼んで
  起動したセッションを選択する。未信頼ディレクトリはAC-WT-1の信頼確認モーダルを出す。失敗はAC-H2-2に従い通知する。
- AC-FM-1: 検索欄・フォーカス対象・「フォーカス」ボタンはボードのツールバーに置く。「フォーカス」ボタンはアイコン＋「Focus」で、フォーカスモード中は `aria-pressed="true"`、名称（`aria-label`・`data-tip`）を「カンバンに戻る」にする。
- AC-M4-1 / AC-E1-1: フォーカスモードは `<dialog>` の `showModal()` で開き、ボードの上にフォーカス中のカードを中央に表示する（ボードは背後に残る）。
  ダイアログ内の閉じるボタン・`Esc`・「フォーカス」ボタン（`f`）でカンバンに戻る。

### 2.3 列（M5・M6・B4・B8・C4・F2・UX7）

- AC-M6-1: 列は開閉せず、常にカードを表示する。列（`role="group"`）のアクセシブルネームは「列名＋件数」だけになる。
  操作ボタンの `aria-label` は列名を含む（例:「<列名> のコメントをまとめてコピー」）。
- AC-C4-1: 列ごとのコピーは `…` メニュー（1つのボタン＋開いたときだけ出る項目）にまとめ、「列を再取得」は `…` の隣のアイコンボタンにする。
  列あたりのTab停止は `…`・「+」・「列を再取得」の3つ以下になる（列見出しはTabで止まらない）。
- AC-B4-1: 列見出しに、件数に加えてタスク進捗バー（完了/全体）、稼働中数・入力待ち数、コメント数、先頭の未完了タスク本文（1行省略）を出す。
- AC-CR-1: 列見出しをドラッグして別の列の位置に落とすと列の並びを入れ替え、AC-CR-SRV-2で保存する。挿入先は横並び（AC-B3-1）では左右、縦積みでは上下の位置で決める。
  保存に失敗したらAC-H2-2に従い通知し、ボードを読み直す。
- AC-CF-1: 列見出しのタイトル行に、お気に入りでない列は「☆」、お気に入りの列は「★」のボタン（`aria-pressed`）を出す。`aria-label` は
  「<列名> をお気に入りに追加」／「<列名> をお気に入りから外す」。押すとAC-CF-SRV-2で付け外しを保存し、ボードを読み直して並びに反映する。保存に失敗したらAC-H2-2に従い通知し、ボードを読み直す。
- AC-F2-1: 完了カードのまとまりは「完了（n）」と表示する。全カードが完了した列は見出しに完了表示を出す。
- AC-LP-1: 列見出しに「セッション起動」ボタンを置き、AC-LP-4 のダイアログを依頼文が空の状態で開く。起動ディレクトリは `/api/backlog-targets` の候補の `docs/tasks/backlog.md` の親（プロジェクトのルート）で、
  候補が複数ならダイアログに「サブプロジェクト」の選択欄を出す。候補0件ならダイアログを開かず通知する。「起動」で AC-SL-SRV-2 を `"chat": true` で呼び、成功したらチャットパネル（AC-CH-1）を開いて起動したセッションのタブを選ぶ。
- AC-CS-1: 列見出しの「列を再取得」は、AC-CS-SRV-1 の同期を行ってからその列を再取得して描画する。同期に失敗したら失敗トーストを出し、列は書き換えない。

### 2.4 カード・カード詳細（H1・H2・H4・H6・M7・M9・B6・C3・C7・CC1）

- AC-UR-1: カード名の横に、最後にそのカードの詳細を開いた時点からの変化を種類ごとのマークで示す（マークは種類ごとに色と文言を変え、文言をアクセシブルネームにも含める）。
  - 「新規」: 既読の記録に無いカード（このとき下の2つは出さない）
  - 「+N タスク」: 記録したタスクID（`tasks[].id`）に無い未完了タスクがN件ある
  - 「応答」: 紐付くセッション（現在＋`history`）のうち状態が `done`・`blocked`・`failed` のものの `updatedAt` の組が、記録した値と異なる（1件以上あるときだけ）
- AC-UR-2: カード詳細を開くと、そのカードのタスクIDとセッションの `updatedAt` を記録してマークを消す。開いたまま再描画（タスク追加・5秒ごとのセッション更新）されたときも記録し直す。
  ボード上部の「すべて既読」ボタンは表示中の全カードを同様に記録する。
- AC-UR-3: 既読の記録はブラウザの localStorage にカードID単位で持ち、todoファイルをまたいで引き継ぐ。記録が無い初回は表示中の全カードを記録し、マークを出さない。
  ボードを読み込むたびに、表示中のファイルに無いカードの記録を消す。
- AC-SP-UI-1: 新規カード追加の送信中は「追加」ボタンを `disabled`・`aria-busy="true"` にし、ヒント行に「タスクに分割中…」を出す。完了後は、2件以上に分かれれば「N件に分けて追加しました」、
  1件なら「カードを追加しました」、分割に失敗したら「分割できなかったため、1件のまま追加しました」と通知する。
- AC-SP-UI-2: カード詳細のタスク行の下に手順をチェックボックスで並べる。切り替えると AC-SP-SRV-4 で保存し、失敗したら元の状態に戻して通知する。手順の操作でタスク自体の完了は変わらない。
- AC-LP-2: 未完了のカードの操作ボタンに「セッション起動」を置き、依頼文の初期値を「このカードの未完了タスクを進めてください。判断が要るところは確認してから進めてください。」にして AC-LP-4 のダイアログを開く。起動後もカード詳細は開かない。
- AC-LP-3: カード詳細の未完了のタスク行に「起動」ボタンを置き、依頼文の初期値を「次のタスクだけを進めてください。判断が要るところは確認してから進めてください。」と、そのタスクの引用（番号・本文・出典）にして AC-LP-4 のダイアログを開く。
- AC-H6-1: タスクのチェックボックスはタスク本文をアクセシブルネームに持ち、本文（行）のクリックでも切り替わる。
  ただし行内のボタン（引用等）のクリックでは切り替わらない。
- AC-M7-1: カード詳細・セッションログ・新規カード追加・全体コメント・フォーカスモードは `<dialog>` の `showModal()` で開く。
  開いている間Tabは背後へ抜けず、Escで閉じ、閉じると開く前にフォーカスしていた要素へ戻る。
- AC-M7-2: 5秒ごとの再描画でカード・列が作り直されても、再描画前にフォーカスしていたカード（カードIDで識別）にフォーカスを戻す。
  開いているカード詳細・入力中の文字は再描画で失われない。
- AC-C7-1: カード詳細は画面右端から出るパネル（全高・既定幅540px）として表示し、左側にボードが見えたままになる。
- AC-C7-2: パネル左端をドラッグして幅を変えられる（最小420px・最大は画面幅から320pxを引いた値）。
  左端のつまみ（`role="separator"`）はTabでフォーカスでき、`←` で広げ `→` で狭められる（1回32px、`Shift` 併用で96px）。幅は localStorage に保存し、次に開いたときも使う。
- AC-C7-3: カード詳細のタスク行のボタン（出典・仕様・設計・引用・編集・削除）は本文の下に並べ、本文は行の幅いっぱいに折り返す。
  各ボタンはアイコンに加えて名前を文字で表示する。フォーカスモードの「後で」も同様に文字を表示する。
- AC-C7-4: カード詳細のセッション欄（AC-CSL-1）は、既定でカード詳細パネルの左隣に全高・幅720px（画面に収まらなければ残り幅）で出す（横並び表示）。
  セッション見出しの切替ボタン（斜め矢印のアイコン、`aria-pressed`。横並び表示中は押下状態）を押すとパネル内のタスク欄の下に戻し、もう一度押すと横並び表示にする。
  パネル内に戻した状態ではログは最大240pxの高さまで広がり、超えた分はログ内でスクロールする。どちらの表示かは localStorage に保存し、リロード後も使う。
- AC-SPH-1: 列の未完了・保留・完了の各リストで、カード名の ` ▸ ` より前（サブプロジェクト名）が同じカードを1か所に集め、その先頭にサブプロジェクト名の小見出しを置く。
  集める順はサブプロジェクトが最初に現れる位置、同じサブプロジェクト内は保存済みの並び順のまま。` ▸ ` を含まないカードは小見出しを付けずに同じ規則で並べる。
- AC-SPH-2: 小見出しの下のカードはサブプロジェクト名のラベルを出さず、` ▸ ` より後だけをタイトルに出す。ドラッグでの並べ替えは同じ小見出しの中でだけ効き、ほかの小見出しへ落としたカードは再描画で元の小見出しに戻る。
- AC-CSL-1: カード詳細の下部は「セッション」欄とし、そのカードのセッションログ（セッションログダイアログと同じ描画。AskUserQuestionの選択肢・「ここから分岐」・
  「資料」ボタンを含む。AC-CC3-1・AC-BR-1・AC-AP-1）と入力欄を置く。保存済みのコメント（`data/comments-*.json`）はカード詳細に表示しない。
  セッションが無いカードは「まだClaudeに依頼していません」と表示する。見出しには現在のセッションの状態ラベル（AC-CC2-5）を出す。
  ログはカード詳細を開いている間5秒ごとに取り直し（AC-UX2-1）、`/api/sessions` の更新で現在のセッションが変わればそれに追従する。
- AC-SLG-1: セッションログ（カード詳細・セッションログダイアログ）の `tool_use`・`tool_result` は既定で折り畳み、見出しに
  `tool_use: <ツール名>`・`tool_result: <ツール名>`（名前が `null` なら `tool_result`）を出す。見出しを押すと本文を開閉する。
- AC-CSL-2: セッション欄の見出しの下に、カードのセッション（現在＋`history`。AC-SH-SRV-1）を起動の古い順に並べたタブ（`role="tablist"`）を出す。
  各タブは起動日時と状態ラベル（AC-CC2-5）を表示し、選んだタブのセッションのログを表示する。既定は現在のセッション。選択中のタブのセッションが
  入力欄の「Claudeに依頼」の送信先（`/api/session/launch` に `jobId` を付ける。AC-MT-SRV-1）、「ここから分岐」の分岐元、送信の取り消しの対象になる。
  New Session・分岐で起動したセッション、返信で別jobIdに替わったセッションは、そのタブを選択した状態にする。
- AC-MT-1: 各タブに閉じるボタン（×、`aria-label="セッションを閉じる"`）を置く。押すと `confirm` で確認してから `/api/session/close`（AC-MT-SRV-2）を呼び、
  閉じたタブが選択中なら現在のセッションのタブを選ぶ。
- AC-MT-2: ボード上のカードのセッション表示（AC-H5 等の状態ラベル）、列の稼働中・入力待ち件数、絞り込み（稼働中・入力待ち）、入力待ち件数のバッジは、
  カードのセッション（現在＋`history`）のうち `blocked` > `working` > `failed` > `done` > その他 の優先順で最上位の1件の状態を使う。
- AC-C3-1: カード詳細の入力欄には「Claudeに依頼」ボタンがある（ほかにAC-NS-1）。「Claudeに依頼」は依頼文を `/api/comments` に記録したうえで（表示はしない）
  `/api/session/launch` を呼ぶ。メモだけを保存するボタンは置かない。`Ctrl+Enter` も「Claudeに依頼」と同じ動作にする。
- AC-NS-1: カード詳細の入力欄に「新規セッションで依頼」ボタンを置く。コメント保存に続けて `/api/session/launch` を `newSession: true` で呼び、
  同じカードの既存セッションへ指示を混ぜずに別の依頼を始められる。busy状態・失敗通知はAC-H1-1・AC-H2-2と共通。
- AC-CC1-2: 新規カード追加は各列見出しの「+」ボタンから、全体コメントはボードツールバーの「全体コメント」ボタンから、
  それぞれ独立した`<dialog>`を開いて行う。
- AC-H1-1: 送信処理中はコメント欄の全ボタンと入力欄を `disabled` にし、押したボタンに `aria-busy="true"` を付け、`aria-label`・`data-tip` を「保存中…」／「起動中…」に変える（表示文言・アイコンは変えない）。
  完了・失敗で元に戻る。サーバーが409を返した場合は「このカードは起動処理中です」と通知する（即時の再試行は再び409になるため「再試行」は付けない）。
- AC-H4-1: 入力欄には見えるラベルを置く（新規カード追加:「列（プロジェクト）」「内容」、コメント欄・タスク追加欄も同様）。
  placeholderだけに頼らない。
- AC-M9-1: 「コピー」ボタンは動詞と対象を明示した文言にする（「全カードのコメントをまとめてコピー」「全体コメントをコピー」
  「この列のコメントをまとめてコピー」）。コピー対象が0件のときは `disabled` にし、理由（「コメントがありません」）を併記する。
- AC-B6-1: タスク本文末尾の「→ <絶対パス>」は本文から外して「出典」ボタンに畳み、押すとパスを表示する（コピー可能）。
  本文途中の相対パス参照は本文の一部として残す。コピー用プロンプト・引用挿入には従来どおりパス込みの本文を使う。
- AC-QT-1: タスクの引用（「引用」ボタン・ドラッグ）は、`#<連番>` を持つタスクでも番号だけにせず `> #<連番> <パス込みの本文>` を挿入する
  （番号はtodoファイル内だけの採番で、起動先セッションのbacklogからは特定できないため）。
  長いコード・パスは折り返してはみ出さない。
- AC-QT-2: カード詳細のタスク本文の一部を選択した状態で「引用」を押すと、選択文だけを引用する（出典パスがあれば `> <出典パス>` に続けて各行 `> `、無ければ各行 `> `）。
  選択がそのタスク本文の外・空なら従来どおり全文（AC-QT-1）。
- AC-QC-1: カード詳細の入力欄とセッションログの返信欄は書式付きの入力欄（contenteditable）とし、引用（「引用」ボタン・タスク行のドロップ・AC-DV-5・AC-SQ-1）は
  カーソル位置にインラインのチップとして入れる（チップの前後に本文を書ける）。チップは引用の1行目（先頭の `> ` を除く）を省略表示し、カーソルを合わせると全文、×で外す。
  送信文は入力欄を先頭から順に、チップを前後空行付きの引用ブロック、本文をそのままのテキストにして連結したもの。貼り付けはプレーンテキストとして入れる。全体コメント欄の引用は従来どおりテキスト挿入。
- AC-H2-1: 通知は最前面（モーダル・パネル表示中も見える）のトースト1か所に出し、`role="status"`（失敗は `role="alert"`）で読み上げる。
- AC-H2-4: トーストは画面上端中央に出す。表示時間の指定が無い通知は3秒で消す（失敗は閉じるまで残す）。トーストにフォーカスがある間、またはポインターを動かして乗せている間は残り時間を止める（静止したポインターの真下に出ただけでは止めない）。
- AC-H2-2: コメント保存・タスク追加・カード追加・チェック切替・並べ替え・セッション起動の失敗は必ず通知し、「再試行」を付ける。
- AC-H2-3: 並べ替え（D&D・キーボード）の保存が失敗（`res.ok` が偽または通信失敗）したら、DOMとクライアント状態を保存前の順序へ戻す。

- AC-DV-1: カード詳細のタスク本文中の `.md` へのリンクを押すと、ページ遷移せずドキュメント表示ダイアログを開き、`/api/doc` の内容を
  Markdownとして整形表示する（本文幅を絞った読み物レイアウト。見出し・表・引用・コード・チェックリストを区別して描く）。相対リンクは
  タスク末尾の出典パス（AC-B6-1）のディレクトリ基準で解決する。描画は `sandbox="allow-same-origin"`（スクリプト不可。選択範囲の読み取りのため同一オリジンだけ許す）の `iframe` で行う。
  ダイアログにはファイル名と絶対パスを出す。取得失敗時はダイアログ内に理由を出す（415は「バイナリファイルは表示できません」）。markedが読めないときと、
  `.md` 以外のファイル（AC-DV-2の一覧から開いた `src/*.sql` 等）は原文をそのまま `<pre>` で出す。
- AC-DV-2: タスク本文中の `/` を含むコード表記（例: `` `ops-work/inbox/order-20261002` ``）は押せるようにし、押すと `/api/doc/resolve` で解決する。
  ファイルが1件ならそのまま表示し、ディレクトリで複数あればダイアログ左側に一覧（instruction.md・plan.md・src/配下のソース等）を出して選んだものを表示する
  （先頭に表示するのは instruction.md → order.md → plan.md → proposal.md の優先順で最初に見つかったもの、無ければ一覧の先頭）。
  解決できない・ファイルが0件なら「表示できるドキュメントがありません」と通知する。

- AC-DV-3: ドキュメント表示ダイアログで1ファイルを開いたとき（AC-DV-1）、`/api/doc/related` の `docs` が2件以上ならダイアログ左側の一覧に出す
  （表示名は `root` からの相対パス、表示中のファイルを現在位置として示す）。AC-DV-2の一覧から開いた場合は一覧を差し替えない。
- AC-DV-4: カード詳細の出典パス（AC-B6-1）を持つタスク行に「仕様・設計」ボタンを置く。押すと、本文の `.md` リンクのうち `/docs/changes/` 配下を指す
  最初のもの（無ければ出典パス）を `path` に `/api/doc/related` を呼び、一覧つきでドキュメント表示ダイアログを開く。先頭に表示するのは
  AC-DV-2の優先順で最初に見つかったもの、無ければ一覧の先頭。`docs` が0件・404のときは、本文テキスト中の最初の相対 `.md` パス
  （`docs/specs/` を持たない ops系の `yyyymmdd-<slug>/instruction.md` など）のディレクトリを `ref`、出典パスを `base` に AC-DV-2と同じく開く。
  それも無い・0件なら「表示できるドキュメントがありません」と通知する。

- AC-DV-5: カード詳細から開いたドキュメント表示ダイアログには「選択部分を引用」ボタンを置く（カード詳細が開いていなければ出さない）。押すと本文の選択範囲を
  `> <ファイルの絶対パス>` に続けて各行 `> ` 付きの引用にし、カード詳細のコメント欄に引用チップ（AC-QC-1）として加えてダイアログを閉じ、コメント欄にフォーカスする
  （送信は既存のコメント欄のボタンで行う）。選択が空なら「引用する範囲を選択してください」と通知し、何も挿入しない。

- AC-DV-6: カード詳細から開いたドキュメント表示ダイアログでは、本文を範囲選択すると選択範囲の右上に「コメント」ボタンを出す。押すとその位置に
  吹き出しを出してコメントを入力する（「完了」・Ctrl/⌘+Enter・Escで確定、空なら破棄、「削除」で破棄）。確定後の吹き出しはコメントの省略表示（最小化）で、
  カーソルを合わせると選択文とコメントの全文（最大化）、外すと最小化に戻り、クリックで編集に戻る。ボタンと吹き出しは本文のiframeの外（ダイアログ上のレイヤー）に出して画面内に収め（横スクロールを生まない）、本文のスクロールに追従し、選択位置が本文の表示範囲外なら隠す。
  資料を切り替えても・ダイアログを閉じても同じカードの間は保持して、その資料を開き直すと同じ位置に出す。コメントが1件以上あるとき、ヘッダーに
  「コメントN件をClaudeに依頼」「新規セッションで依頼」を出し、各件を `> <絶対パス>`・`> <選択文>`（行ごと）とコメントの組にして空行区切りで
  1つのコメントにまとめ、AC-C3-1・AC-NS-1と同じ流れで保存・起動する。送信した時点で全件を消してダイアログを閉じる。
- AC-DV-7: AC-DV-6でコメントを確定した選択範囲は、本文上で薄い黄色の背景でハイライトする（CSS Custom Highlight API。使えないブラウザでは出さない）。
  コメントの削除・送信で消え、資料を開き直したときも保持中のコメントの範囲に出す。

- AC-AT-1: カード詳細のコメント欄とセッションログの返信欄にファイル（画像を含む）をドロップ、またはクリップボードのファイル（スクリーンショット等の画像を含む）を貼り付けると、1件ずつ `/api/attachments` に保存し、
  カーソル位置に `[添付] <絶対パス>` を1行ずつ挿入する（Claudeへはパスとして渡り、セッションがそのファイルを読む）。アップロード中は
  「添付中…」、失敗はファイル名付きで通知する。タスク行のドラッグ（引用）は従来どおり。
- AC-SQ-1: カード詳細のセッション欄とセッションログダイアログのログを範囲選択すると、選択範囲の近くに「引用」ボタンを出す。押すと選択文を各行 `> ` の引用にして
  そのビューの入力欄の引用チップ（AC-QC-1）に加える。
- AC-UN-1: カード詳細・セッションログ返信欄・AC-DV-6のコメント依頼の送信は押してすぐ行い、入力欄を空にする。送信後（起動成功、または稼働中でコメントのみ保存した場合）の通知トーストに「取り消す」を付け、5秒表示する。押すと `/api/session/cancel` に
  その送信のコメントの `at` と起動したjobIdを渡し、成功したら「送信を取り消しました（セッションを停止）」（停止しなかったら「依頼の記録を削除しました」）と通知し、
  同じカードを開いたままで入力欄が空なら、送信前の入力欄（チップを含む。AC-DV-6ならコメント）を戻す。分岐（AC-BR-1・AC-BR-2）は対象外。409は「セッションが切り替わったため取り消せません」と通知する。Claudeが既に行った作業は戻らない。

### 2.5 セッション（H5・B7・F3・F5・CC2・CC3・UX2・UX4・UX6・UX7）

- AC-H5-1: セッション一覧（AC-SL-1）の各行は `<button type="button">` で、キーボード（Tab→Enter/Space）でAC-SL-2の操作ができる。
- AC-LP-4: 起動ダイアログは、起動する対象の名前・依頼文・model/effort の選択（初期値は AC-MS-2 と同じ）・「起動」ボタンを持つ。「起動」（`Ctrl+Enter` も同じ）を押すまでセッションは始まらない。依頼文が空なら送信せず、欄にエラーを出す。
  カード・タスク行からの起動は AC-NS-1 と同じ経路（コメント保存 → `newSession: true`）で送り、通知・取り消し・失敗時の扱いも同じにする。列からの起動は、送信中は「起動」を `disabled` にし、失敗したら入力を残したまま AC-H2-2・AC-WT-1 に従う。
- AC-B7-1: Claudeセッションの状態はタスクカード（ボード上の状態行と、カード詳細のセッション欄。AC-CSL-1）に表示する。ヘッダーには置かない。
  左側パネルには、カードを横断した一覧（AC-FW-1）だけを置く。
- AC-FW-1: 左側パネルの先頭に「いまの状況」として「自分待ち」「Claude が作業中」「今日やる（未着手）」の3つの一覧と件数を出す。
  自分待ちは代表セッションが `blocked`・`failed` のカードと、AC-UR-1の「応答」が付いたカード。作業中は代表セッションが `working` のカード。
  今日やるはステータスが「今日やる」で、自分待ち・作業中・完了のどれでもないカード。カードに紐付かないセッション（`/api/sessions/all` の
  `card` が `null`）も、`blocked`・`failed` なら自分待ち、`working` なら作業中に「カード外のセッション」として並べる。
  行を押すとカード詳細（カード外はセッション管理のそのセッション）を開く。0件の一覧は「なし」と出す。
- AC-FW-2: カードには、AC-FW-1と同じ判定で「自分待ち」「稼働中」のバッジを出す。自分待ちのときは「応答」の未読マークを重ねて出さない。
- AC-FW-4: 「いまの状況」に「今日やるをまとめて依頼」ボタンを置く。ダイアログに、ステータスが「今日やる」で作業中・自分待ち・完了のどれでもないカードを
  チェック付き（既定ですべて選択）で並べ、依頼文（既定文あり）を選んだ各カードへ「Claudeに依頼」と同じ経路（コメント保存→起動）で順に送る。
- AC-FW-5: 「1日の振り返り」ボタンで、表示中のボードの完了カード・未完了カード（自分待ち・作業中・今日やるだったものは注記）と、
  `/api/costs/cards` の費用の合計を Markdown で表示し、「Markdown をコピー」でクリップボードにコピーする。
- AC-FW-6: カードからセッションを起動する直前、5時間または7日間の使用率（AC-RL-1）が80%以上でリセット前なら「使用率が N% です」をトーストで出す
  （起動は止めない。10分に1回まで）。
- AC-FW-3: 通知を許可していない（`Notification.permission` が `default`）とき「状態が変わったら通知する」ボタンを出す。許可されていれば、
  カードやカード外のセッションが作業中から自分待ち・完了に変わったとき、ウィンドウにフォーカスが無ければデスクトップ通知を出す。
- AC-F3-1: セッションログが空のとき、理由（「起動直後でまだログがありません」／「紐付くログがありません」）と「再取得」ボタンを出す。
- AC-F5-1: 入力待ちセッションがn件（n≥1）のとき `document.title` を `(n) Today Todo` にし、faviconにも件数の目印を出す。0件で元に戻す。
- AC-CC2-1: セッションログダイアログには返信欄（テキストエリア＋「このセッションに送信」ボタン）がある。送信は
  カード詳細のコメント欄「Claudeに依頼」と同じ経路（`/api/comments`保存→`/api/session/launch`で
  `--resume`起動）を通り、busy状態（入力欄・ボタンのdisabled、文言変化）・409/失敗時の挙動
  （AC-H1-1・AC-H2-2）もカード詳細と共通にする。
- AC-CC2-2: 既存セッションへの返信（`/api/session/launch`、`newSession` なし）は、AC-JS-SRV-1の状態で次のように扱い、同じjobIdのまま会話を続ける。
  - `working`: `claude` を呼ばずコメント保存のみに留め、`200 { "launched": false, "reason": "already-running" }` を返す（画面はその旨をトースト通知する）。
  - `blocked`・`done`・`failed`: `claude stop <jobId>` の後に `VIEWER_STOP_SETTLE_MS`（既定3000ms）待ってから、`claude --bg --resume <sessionId> <指示>` を実行する
    （`-n`・`--model`・`--effort` を付けない。AC-MS-SRV-3）。stop の直後はCLIがまだ稼働中と判定してコピーを起動することがあるため待つ。
    返った jobId が元と違えば（出力に `started a copy` の note が無くてもコピーとみなす。実機で note 無しのコピーが起きたため）、コピーを `claude stop`・`claude rm` して同じだけ待ち、1回だけやり直す。やり直してもコピーなら、それをカードに紐付けて
    `"copied": true` を返し、元ジョブは `claude rm` する（失敗しても応答は変えず、標準エラーに記録する）。ただし元ジョブが `EnterWorktree` を `tool_use` で呼んでいた場合は、
    `claude rm` がworktreeごと消して継続先の作業場所を失わせるため削除しない。
  - `/api/session/launch`・`/api/session/branch` はどの起動でも指示の直前に `--` を置く（`-` で始まる指示をCLIがオプションと解釈しないため。`--` は返信のコピーの原因にならない）。
  - `sessionId` はstate.jsonの `sessionId`、無ければ `linkScanPath` のファイル名（`<UUID>.jsonl`）から取る。
  - ジョブが削除済み（state.jsonが無い）で、sessionsに控えた `transcriptPath`（AC-CO-SRV-5）が実在すれば、そのファイル名のUUIDで
    `claude --bg <model/effort指定> --resume <UUID> -n <名前> <指示>` を実行する（stop はしない）。
  - どれでも `sessionId` が取れなければ新規起動し、`"resumed": false` を返す（画面は「履歴を引き継げなかったため新規セッションで起動しました」と通知する）。
    resumeしたときは `"resumed": true`。
  - 返信（resume）の指示には新規起動の前置き（「「列」の「カード」について、以下の指示を実行してください:」）を付けない。transcriptの最後のエントリが
    `AskUserQuestion` の `tool_use` のときは `直前の質問「<question>」への回答: <返信>` の形にする（stop を挟むとCLIはツール呼び出しを中断扱いにし、
    素の返信を質問への回答と結び付けないため。質問が複数なら ` / ` で連結）。
  返信成功時、開いたままのセッションログダイアログは最新のセッション情報へ追従する（AC-CC2-4）。
- AC-CC2-4: セッションログダイアログを開いている間、5秒ごとのセッション状態の更新（`/api/sessions`）のたびに、ダイアログのカードの最新のセッションを反映する。
  jobIdが変わっていれば新しいジョブのログへ切り替え、同じなら状態ラベルとAC-CC3-1の選択肢の有無を更新する。ログの再取得は状態にかかわらず5秒ごとに行う
  （起動直後でstate.jsonがまだ無いジョブや、開いた後に状態が変わったジョブのログも更新される）。
- AC-CC2-5: セッションの状態ラベルは `working`「稼働中」、`blocked`「入力待ち」、`done`「完了」、`failed`「失敗」、`unknown`「不明（ジョブ削除済み）」とし、
  それ以外の値は「不明（<値>）」と表示する。
- AC-BR-2: 返信欄には「このセッションに送信」の隣に「新しいセッションで依頼」ボタンを置く。押すと、ログ中で最後のassistantテキストエントリを
  起点にAC-BR-1と同じ分岐を行う（＝それまでの会話履歴を引き継いだ新しいセッションに返信欄の文を依頼する）。稼働中のセッションでも押せる。
  該当エントリが無いときは「引き継げる会話がまだありません」と通知して何もしない。返信欄が空のときの挙動・busy状態・失敗通知はAC-BR-1と共通。
  返信欄のボタンはカード詳細のコメント欄と同じく、入力欄（全幅）の下の行に右寄せで「Claude」（このセッションに送信）→「New Session」の順に並べる。
- AC-BR-1: セッションログのassistantのテキストエントリごとに「ここから分岐」ボタンを置く。押すと返信欄の文を指示として
  `/api/session/branch` を呼び、成功したらそのカードのセッションは分岐先に切り替わる（ログダイアログは閉じる）。返信欄が空なら
  「分岐後の指示を返信欄に入力してください」と通知して何もしない。busy状態・失敗通知はAC-CC2-1と共通。表示中のtodoファイルのセッションのみ対象。
- AC-AP-1: セッションログのヘッダーに「資料」ボタンを置き、押すとそのセッションが書いた資料（AC-AP-SRV-1）をカードのドキュメント表示と同じダイアログで開く。
  0件なら「このセッションが書いた資料はありません」と通知してダイアログは開かない。資料が2件以上なら左のドキュメント一覧に全件を並べ、
  `locked` の資料は🔒付き、存在しない資料は「（削除済み）」付きの無効ボタンにして開けない。最初は開ける資料のうち一覧の先頭を表示し、開ける資料が1件も無ければ通知してダイアログは開かない。
  本文はMarkdownならカードのドキュメント表示と同じ描画、HTMLはスクリプト不可の `iframe`、画像は `img` で表示する。
  資料の表示中は、カードのドキュメント表示にあるコメント注釈・コメント依頼ボタンは出さない。
- AC-AP-2: 資料の表示中も「選択部分を引用」ボタンを置く。押すと本文の選択範囲を `> <資料の絶対パス>` に続けて各行 `> ` 付きの引用にし、
  資料を開いたビュー（セッションログダイアログまたはカード詳細のセッション欄）の返信欄に引用チップ（AC-QC-1）として加えてダイアログを閉じ、返信欄にフォーカスする。
  選択が空（HTML・画像の資料は選択を読めないため常に空）なら「引用する範囲を選択してください」と通知し、何も挿入しない。
- AC-CC3-1: セッションが入力待ち（blocked。AC-JS-SRV-1で `tempo: "blocked"` の回答待ちを含む）で、回答待ちの`AskUserQuestion`があるときは、
  質問文と選択肢（ラベル）をボタンとして表示する。質問ごとに枠で区切り、見出しに `<番号>/<総数>`（複数問のときのみ）と `header` をチップで出す。回答を選んだ質問は枠の左端を強調する。CLI 2.1.291は回答されるまでその`tool_use`をtranscriptに書かず、state.jsonの
  `block.questions` にだけ置くため、質問は `GET /api/sessions` などのセッション情報の `questions`（state.jsonの `block.questions`。無ければ `null`）から取る。
  `questions` が無いときは、従来どおりログの直近のエントリが`AskUserQuestion`ツール呼び出しならその入力を使う。
  最初のターンで回答待ちになったジョブはtranscriptの所在がまだ分からずログが取れない（404）が、そのときも `questions` があればボタンを出す。ボタンを押しても送信しない。押したボタンを
  その質問の選択として `aria-pressed="true"` にし（同じ質問の別ボタンを押せば選び直せる）、返信欄に選択内容を入れる。返信欄の内容は、1問ならラベルそのもの、
  複数問なら選択済みの質問について `「<question>」: <ラベル>` を質問順に ` / ` で連結した文とする。
  `multiSelect` の質問はボタンを押すたびに選択を切り替え（`aria-pressed` をトグル、別ボタンの選択は外さない）、その質問の `<ラベル>` は選択中のラベルを選択肢の順に `, ` で連結したものとする。
  `block.questions` 由来の質問はCLIが `multiSelect` を書き残さず判別できないため、すべて `multiSelect` として扱う。
  選択が0件になった質問は未回答に戻す。送信は返信欄の「このセッションに送信」で行う
  （経路はAC-CC2-1・AC-CC2-2と同じ。送信前に返信欄を編集して追記できる）。送信中は他の返信欄
  コントロールと同様にボタンをdisabledにする。
- AC-UX2-1: 稼働中セッションのログの定期更新（5秒ごと）は、取得したエントリ列が描画済みと同じなら描画しない。描画済みの後ろに
  エントリが増えただけなら増えた分を追記し、既存の行は作り直さない。それ以外は全体を描き直し、再描画前にフォーカスしていた
  「ここから分岐」ボタンへフォーカスを戻す。いずれの場合もフォーカスは失われない。ログ末尾への自動スクロールは、そのジョブの初回描画時と、
  描画前にログの最下部付近（残り40px未満）にいたときだけ行い、読み返し中のスクロール位置は保つ。
- AC-WT-1: セッション起動・返信・分岐がAC-WT-SRV-1の403になった場合、モーダルダイアログ（`<dialog>`、`aria-labelledby` で見出し
  「このワークスペースを信頼しますか？」に紐付け）を開く。本文に「Claude Codeはこのフォルダ内のファイルを読み取り、書き込み、
  または実行する場合があります。このワークスペースを信頼する場合のみ、続行してください。」と `<cwd>` を表示し、ボタンは
  「キャンセル」「ワークスペースを信頼」の2つ。初期フォーカスは「キャンセル」。「キャンセル」・Esc では何も送らず閉じる。
  「ワークスペースを信頼」を押したときだけ `/api/workspace/trust` を呼び、成功したら閉じて同じ送信を再試行する（「新規セッションで依頼」の
  再試行も `newSession: true` のまま送る）。信頼設定の失敗時は閉じてAC-H2-2に従い通知する。トーストでの信頼確認は出さない。
- AC-UX6-1: AC-CC3-1の選択肢に `description` があれば、ボタンの直下に可視テキストで表示し、ボタンの `aria-describedby` で紐付ける
  （`title` 属性だけに頼らない）。選択肢ごとに「ボタン＋説明」を縦に並べた単位とし、単位どうしは折り返して並べる。

### 2.5a スキル（SK）

- AC-SK-1: ヘッダーの「スキル」ボタンで `<dialog>` を開き、スキル一覧（AC-SK-SRV-1。名前と説明。絞り込み入力つき）、依頼欄、
  skill作成セッションの一覧（AC-SK-SRV-3。状態ラベル・依頼文・起動日時）を表示する。
- AC-SK-2: 依頼欄の「作成を依頼」でAC-SK-SRV-2を呼び、起動したセッションを選択してログを表示する。セッション一覧の行を押すとそのログ
  （セッションログと同じ描画。AskUserQuestionの選択肢を含み、「ここから分岐」は出さない）を表示し、「このセッションに送信」でAC-SK-SRV-4を呼ぶ。
  ダイアログを開いている間は5秒ごとに一覧と選択中のログを取り直す。失敗はAC-H2-2に従い通知する。
- AC-SK-3: 依頼を送る入力欄（カード詳細の入力欄・セッションログの返信欄・ドキュメントのコメント・スキル画面の依頼欄）で、行頭または空白の直後に `/` を入力すると、
  カーソル位置の `/<入力中の文字>` に名前が前方一致（無ければ部分一致）するスキルを最大8件、説明つきで候補表示する。↑↓で選び、Enter・Tabで
  `/<name> ` に置き換え、Escで閉じる（候補表示中のEnterは送信しない）。候補はクリックでも選べる。スキル一覧は初回に取得し、スキル画面を開くたびに取り直す。

### 2.6 キーボード操作（C1・C2・C5・L4）

- AC-C1-1: 入力欄にフォーカスがなく、ダイアログが開いていないとき、次のショートカットが効く:
  `j`/`k` カード移動、`Enter` カード詳細を開く、`x` フォーカス中カードの先頭の未完了タスクをチェック、`/` 検索欄へ、
  `f` フォーカスモード切替、`?` ショートカット一覧を開く。
- AC-C2-1: すべての複数行入力欄で `Ctrl+Enter`（macは `Cmd+Enter`）が既定の送信ボタンを押したのと同じ動作になり、欄の近くに案内を出す。
  カード詳細の入力欄の既定は「Claudeに依頼」。
- AC-C2-2: 「Claudeに依頼」ボタンを持つカード詳細の入力欄と、「このセッションに送信」ボタンを持つセッションログの返信欄では、修飾キーなしの `Enter`（IME変換中を除く）が
  それぞれのボタンと同じ動作になり、`Shift+Enter` で改行する。
- AC-C5-1: フォーカス中のカードで `Alt+↑`/`Alt+↓` を押すと列内で1つ上/下へ移動して保存され、フォーカスはそのカードに残る。
  カードの操作メニューにも「上へ」「下へ」がある。

### 2.7 検索・絞り込み・URL（D1・D2・D3・L5・UX7）

- AC-D1-1: ヘッダーの検索欄への入力で、カード名・タスク本文に一致するカードだけを表示し、一致箇所を強調し、一致の無い列を隠す。
  空にすると元の表示に戻る。
- AC-D2-1: ボード上部（ツールバーの下の段）に絞り込みチップ「未完了のみ」「コメントあり」「稼働中」「入力待ち」「未読」「今日やる」「未着手」「保留」を持ち、複数選択はAND。検索と併用できる。
  「未読」はAC-UR-1のマークが1つ以上付いたカードを指す。
- AC-D3-1: 表示中ファイル・フォーカスモード（とその対象）・開いているカードをURLの `#` 以降に反映し、
  再読み込みやURL共有で同じ状態を復元する。`#` の情報が不正・古い場合や、`#` のファイルが最新のtodoファイルでない場合は無視して通常表示にする。
- AC-FL-1: 表示するtodoファイルは `/api/files` の先頭（最新）に固定し、画面からファイルを切り替えるUIは持たない。ボード上部に列へ移動するセレクトも持たない。
- AC-FL-2: 表示中のボードの日付が端末の今日より前なら、ボード上部に「これは MM/DD のボードです。今日（MM/DD）の todo はまだありません。」の帯と
  「todo-import を実行」ボタン（AC-TI-1 と同じ動作）を出す。

### 2.8 フォーカスモード（M3・E2〜E5）

- AC-E5-1: フォーカス対象として、各列に加え「全列の未完了」「★を付けたカード」「今日やるのカード」を選べる。★はカード詳細とカード上のボタンで付け外しでき、
  ステータスと同じくサーバーに保存する（AC-ST-1）。
  フォーカス対象の初期値は「今日やるのカード」で、未完了の「今日やる」カードが0件なら「全列の未完了」にする。
- AC-E3-1: 「後で」はそのカードを今回のフォーカスの並びの最後に回す（保存しない。フォーカスモードを抜けると元の並び）。
  「次へ」は並びを変えず次へ進む。
- AC-M3-1 / AC-E2-1: 終了画面は、対象の未完了が0件なら「すべて完了しました」、未完了が残ったまま一巡したら「一巡しました（未完了n件）」
  と出し分け、後者には「もう一周」を置く。
- AC-E4-1: フォーカスモード中（入力欄外）は `→` 次へ、`Space` 先頭の未完了タスクをチェック、`Esc` カンバンへ戻る。

### 2.8b Inbox（IB）

- AC-IB-1: ボードのツールバーの「Focus」ボタンの右に「Inbox」ボタン（アイコン＋「Inbox」、メモが1件以上なら件数バッジ）を置き、押すと Inbox 画面を画面右端に寄せたパネル（`<dialog>` の `show()`、背景を暗くせずボードを操作可能なまま）で開く。もう一度押す・`Esc`・閉じるボタンで閉じる。
  パネルの高さはヘッダーの下から画面下端までで固定し、メモ一覧だけをスクロールする。ボードの列が横に並ぶ幅（900px以上）では、開いている間ボードの右側にパネル幅ぶんの余白を空け、右端の列がパネルに隠れないようにする。
  閉じても編集中のメモは入力途中の本文ごと編集状態のまま残し、再び開けば続きを編集できる。
- AC-IB-2: Inbox 画面の上部に新規メモの入力欄（複数行）と、入力欄のすぐ下のヒント行の右端に「追加」ボタン（文字付きの主ボタン）を置く。`Ctrl+Enter` も「追加」と同じ。下にメモを新しい順に並べ、各メモに本文・作成日時（`ja-JP` の短い日付と時刻。編集済みなら更新日時も）と「編集」「削除」「プロジェクトへ移す」を置く。
  メモが0件なら一覧の代わりに「上の欄に書いて Ctrl+Enter で追加」と出す。
  編集は行内の入力欄で、編集中はそのメモのボタンを「保存」（主ボタン）「キャンセル」に入れ替え、「Ctrl+Enter で保存 / Esc で取消」のヒントを出す（`Ctrl+Enter`・`Esc` でも同じ）。削除は AC-CB-UI-1 と同じく「元に戻す」付きの通知を10秒出してから送信する。
  一覧の更新（追加・削除・移動・再取得）は、編集中のメモの入力欄と入力途中の本文を保ったまま他のメモに反映する。編集中のメモが一覧から無くなった（削除・移動された）場合は編集も終える。
- AC-IB-3: 新規メモ・編集中の入力欄へのファイルのドロップ・貼り付けは AC-AT-1 と同じく扱い、保存先を AC-IB-SRV-4 にする。
- AC-IB-4: 「プロジェクトへ移す」は Inbox 画面の上へ小さなダイアログを重ねて開き、列（当日ボードの列）・書き込み先（`/api/backlog-targets` の候補が複数の列でだけ）・
  タスク本文（メモの先頭の空でない行を初期値に編集可）を選んで「移す」で AC-IB-SRV-5 を呼ぶ。成功したら一覧からメモを消し、「<列名> に移しました（列を再取得で反映）」と通知する。失敗は AC-H2-2 に従い通知する。
- AC-IB-5: 各メモは左端のドラッグ取っ手でドラッグでき（本文はマウスで範囲選択してコピーできる。編集中は取っ手を出さない）、ボードの列へドロップすると、その列へ移す。ドラッグ中はドロップ先の列を強調する。メモが1件以上あるときは、メモ一覧の上に「メモをボードの列へドラッグすると、その列の backlog.md へ移せます」と出す。
  ドロップした列の書き込み先候補（`/api/backlog-targets`）が1件ならタスク本文をメモの先頭の空でない行として AC-IB-SRV-5 を直接呼び、成功時の通知・一覧更新は AC-IB-4 と同じ。
  候補が2件以上なら、AC-IB-4 のダイアログを列を選んだ状態で開く。候補0件・失敗は AC-H2-2 に従い通知する。

### 2.8c クイックチャット（CH）

- AC-CH-1: 画面左下に円型のアイコンボタン（`aria-label`・`data-tip` は「Claudeチャット」）を常に表示する。押すとチャットパネル（`<dialog>` の `show()`、背景を暗くせずボードを操作可能なまま）を
  ボタンの上に開き、もう一度押す・`Esc`・閉じるボタンで閉じる。開いている間はボタンに `aria-expanded="true"` を付け、AC-CH-SRV-1を5秒ごとに取り直して表示を更新する。
  閉じても入力途中の本文と選択中のタブは残す。
- AC-CH-2: パネルは上から、見出し「Claude」、タブ（AC-CH-SRV-1のセッション。並び・表示・閉じるボタンはAC-CSL-2・AC-MT-1と同じで、閉じるはAC-CH-SRV-4を呼ぶ）、
  選択中のタブのセッションのログ（セッションログと同じ描画。「ここから分岐」は出さない）、起動ディレクトリ欄（初期値は `defaultCwd`）、入力欄、
  model/effortの選択（初期値はAC-MS-2と同じ）、「Claude」「New Session」ボタンを置く。既定のタブは最後のセッション。
  セッションが0件ならログの代わりに「下の欄から依頼すると新しいセッションを起動します」と出す。
- AC-CH-3: 「Claude」は選択中のタブのセッションへAC-SL-SRV-3で送り（model/effortは渡さない）、タブが無ければ「New Session」と同じ動作にする。
  「New Session」は起動ディレクトリ・入力欄の本文・model/effortでAC-SL-SRV-2（`"chat": true`、名前は省略）を呼び、起動したセッションのタブを選ぶ。
  返信で別jobIdに替わったときはそのタブを選ぶ。成功したら入力欄を空にする。稼働中で送れなかったときは「このセッションは稼働中です。完了または入力待ちになってから送ってください」と通知し、入力欄を残す。
  入力欄の `Enter`（IME変換中を除く）は「Claude」、`Shift+Enter` は改行。未信頼ディレクトリはAC-WT-1の信頼確認モーダルを出し、失敗はAC-H2-2に従い通知する。
  送信処理中は両ボタンを `disabled` にする。
- AC-CT-1: チャットパネルの右側（幅900px未満では会話の下）に「タスク候補」を常に置き、選択中のタブの候補を新しい順に並べる。0件なら「話した内容から、タスクの候補がここに溜まります」と出す。
  送信（AC-CH-3 と AC-LP-1 の列からの起動）が成功したら AC-CT-SRV-1 を呼び、その間は「タスクを探しています…」を出す。送信の完了表示や次の入力は、抜き出しを待たない。
- AC-CT-2: 候補は、題名の入力欄・列の選択欄・（書き込み先の候補が複数の列でだけ）書き込み先の選択欄・手順の一覧（あるときだけ、畳んだ状態）・「追加」「捨てる」を持つ。定期更新で描き直しても、編集中の内容とフォーカスを保つ。
- AC-CT-3: 「追加」は AC-CT-SRV-3 を呼び、成功したら候補を消してボードを読み直し「カードを追加しました」と通知する。題名か列が空なら送信せず、欄にエラーを出す。「捨てる」は AC-CT-SRV-4 を呼ぶ。失敗は AC-H2-2 に従う。
- AC-CT-4: 未処理の候補があるタブを閉じるときは、確認文に「未追加のタスク候補 N件も消えます」を加える。

### 2.8a カードのステータス（ST）

- AC-ST-1: 未完了カードのステータスは「未着手（既定）」「今日やる」「保留」のいずれか。完了はタスクのチェック状態から決まり、
  ステータスとは独立に扱う（完了カードにはステータスを表示しない）。ステータスは AC-CO-SRV-3 でカードIDごとにサーバーへ保存し、
  日をまたいでも別のブラウザでも同じにする（未着手は保存しない）。保存に失敗したら元に戻してトーストで知らせる。
  以前の `localStorage` の `viewer:status:<ファイル名>`・`viewer:starred:<ファイル名>` が残っていれば、そのファイルを初めて開いたときに
  サーバーへ移して消す。
- AC-ST-2: カード上のステータスボタンは「今日やる」の付け外しのトグルで、「今日やる」なら未着手に、それ以外（未着手・保留）なら
  今日やるにする。`aria-label` は現在のステータスと押した後のステータスを含む。保留の付け外しはカードの⋯メニュー
  （「保留にする」／「保留を解除」、解除後は未着手）で行う。カード詳細には3択（未着手・今日やる・保留）のボタンを並べ、
  押したものに直接切り替える（現在値は `aria-pressed="true"`）。
- AC-ST-3: 「今日やる」「保留」のカードはタイトル上にステータスのバッジを出す。並び順は変えない。
- AC-ST-5: ツールバーの「今日やる」絞り込みチップは、未完了の「今日やる」カードの件数を「今日やる（n）」と表示する。0件なら件数を出さない。
- AC-ST-4: 「保留」のカードは列の未完了一覧から外し、完了の上に「保留（n）」の折りたたみ（既定は閉）としてまとめる。
  列見出しの進捗・件数は従来どおり保留カードを含めて数える。

### 2.9 空状態・読み込み・入力エラー（F1・F4・F6・UX1・UX5）

- AC-F1-1: 全体コメントが0件のとき、全体コメントの`<dialog>`内に用途の説明を表示する。
- AC-F1-2: todoファイルが1つも無いとき、ボード領域に「今日のtodoファイルがまだありません」・作られるファイルの説明・
  「todo-import を実行」ボタン（AC-TI-1 と同じ動作）を表示する。この状態でも画面の操作は登録し、AC-TI-2 でボードを読み込んだ後は通常どおり使える。
- AC-F4-1: ボードの読み込み失敗時は、理由（HTTPステータスとサーバーの `error`、通信失敗なら「サーバーに接続できません」）と
  「再試行」ボタンを表示する。
- AC-F6-1: 表示中のtodo.mdが外部で更新されたら（`/api/board/version` の `mtimeMs` が読み込み時と異なる）、
  列・カードを選ぶフォームのダイアログ（新規カード・Inboxの移動・モデル設定）、ポップオーバー、メニューが開いておらず、
  文字が入った入力欄（テキスト系のinput/textarea、contenteditable）にフォーカスが無ければ、通知を出さずにボードを読み直す
  （チェックボックス・select・空の入力欄にフォーカスが残っているだけなら読み直す）。カード詳細パネルを開いていた場合は、入力中の文字を残したまま同じカードの最新内容で表示し直す（カードが消えていれば閉じる）。どれかに該当する間は「新しい内容があります」と「再読込」を通知し、
  該当しなくなった次の確認で自動で読み直す。確認間隔は既存の5秒更新に合わせる。
- AC-UX1-1: Markdownの描画ライブラリ（marked、CDN読み込み）を読み込めなかった場合も、カード詳細・フォーカスモードは開き、
  タスク本文を原文のテキストで表示する。
- AC-UX5-1: 新規カード追加（列・内容）・タスク追加・全体コメントの送信（ボタン・`Ctrl+Enter`とも）で空欄があれば、送信せず、
  空の欄ごとに欄の直下へエラー文（「列（プロジェクト）を入力してください」「内容を入力してください」「タスクの内容を入力してください」
  「コメントを入力してください」）を出し、その欄に `aria-invalid="true"` を付け、エラー文を `aria-describedby` に加える（既存の入力ヒントは残す）。
  最初の空欄へフォーカスする。その欄に入力するか、ダイアログを開き直す・カード詳細で別のカードを開くと、エラー文・`aria-invalid`・追加した紐付けを外す。

### 2.10 その他のアクセシビリティ・表記（UX8）

- AC-A11Y-1: ページに `<main>` と `h1`（「Today Todo」）がある。`title` 属性でしか見えなかった情報は、画面上の文字か `aria-label` でも得られる。
- AC-UX8-1: 画面に出す日時・数値の書式（コメント日時・最終取得時刻・セッションの起動日時・レート制限のリセット時刻と取得時刻・
  トークン数の桁区切り）は、ブラウザのロケールによらず `ja-JP` で表示する。
