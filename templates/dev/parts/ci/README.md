# 節約型の CI と、スマホで確認する流れ

GitHub Actions の無料枠を、確認の往復で使い切らないための設定と決まり。
試着は店の中で何度でもして、会計は1回で済ませるのと同じで、見て直すのは下書きの PR で繰り返し、CI は最後に1回走らせる。

```mermaid
flowchart LR
  D["下書きの PR に push<br/>（CI は走らない）"] --> P["プレビューの URL を<br/>スマホで見る"]
  P -->|直す| D
  P -->|OK| R["ready にする"] --> T["Test を1回"] --> M["マージ"]
```

| 物 | 役目 |
|---|---|
| `.github/workflows/test.yml` | ready の PR でだけ `npm test` を流す |
| `.github/workflows/claude.yml` | PR や Issue で `@claude` と書くと Claude が返信する（任意） |

## 入れ方

先にテストの土台（`../test-base/README.md`）を入れる。`test.yml` は `npm test` が依存とブラウザをそろえる前提で書いてある。

```bash
T=$HOME/projects/_templates/dev/parts/ci
mkdir -p .github/workflows
cp -n "$T"/.github/workflows/test.yml .github/workflows/
```

`claude.yml` は、使うときだけ同じようにコピーする。Actions のシークレット `CLAUDE_CODE_OAUTH_TOKEN` の登録が要り、登録は人が行う。

エージェント向けの指示ファイル（`CLAUDE.md` か `AGENTS.md`）に足す。

```markdown
- PR は下書きで出す。画面や操作を変えたら、ready にする前にプレビューの URL を渡し、OK をもらう
- 指摘の直しは同じブランチに積む。確認1回ごとに PR を分けない
- ready にする前に、手元で `npm test` を通す。下書きの間は CI が走らない
- main と衝突していなければ、PR に main を取り込み直さない（取り込むたびに CI が走る）
```

プレビューは、ブランチごとに URL が出る仕組み（Cloudflare Pages など）を使う。保存データは URL ごとに別になるので、引き継がれない。

## ワークフローを足すとき

足す前に「月に走る回数 × 1回の分数 × 単価」を見積もる。GitHub が用意する標準のランナーは、公開リポジトリなら無料。非公開では次の額がかかる（[公式の料金](https://docs.github.com/en/billing/concepts/product-billing/github-actions)、2026-12-31 に確認）。

| ランナー | 1分 |
|---|---|
| Linux 2コア | $0.006 |
| macOS | $0.062（Linux の約10倍） |

無料枠は Free が月 $12、Pro が月 $18 ぶん。支払い方法を登録していなければ、使い切ると止まる。

- iPhone・Android の組み立ては、PR ではネイティブ側のファイルを変えたときだけ `paths` で絞って走らせる。画面の変更での壊れは、週1回の定期実行で見つける
- `paths` で絞ったワークフローは、必須チェックにしない。起動しない PR がチェック待ちのまま止まる
- どのジョブにも `timeout-minutes` を付ける
