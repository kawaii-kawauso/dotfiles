# ストア公開の準備表

App Store と Google Play に出すまでに要る物を、時間のかかる順に並べた表と、下書きのひな形。
引っ越しの準備と同じで、荷造りより先に、電気や水道の申し込みのような「待ち時間のある手続き」から始める。

| 物 | 役目 |
|---|---|
| `store/checklist.md` | やることの表。だれがやるか、待ち時間、出典つき |
| `store/data-inventory.md` | 集めるデータの一覧。プライバシーポリシーと、両ストアの申告を、ここから写す |
| `store/listing/ja.json` | ストアの名前と説明文 |
| `store/check-listing.test.mjs` | 文字数の超過と、画像の大きさ・形式の間違いを見つける |

## 入れ方

```bash
T=$HOME/projects/_templates/dev/parts/store-release
mkdir -p store
cp -Rn "$T"/store/. store/
```

1. 作り始めたら、`checklist.md` の「待ち時間のある物」を先に見る
2. `listing/ja.json` を書く。ほかの言語は、同じ形で `en.json` のように足す
3. 画像を `store/images/` に置く。名前と大きさは `checklist.md` の表のとおり
4. `node --test store/check-listing.test.mjs` を流す。文がまだ空の間は、その欄を知らせて落ちる。ふだんの `npm test` には入れない（準備が終わるまで、関係ない PR まで落ちるため）

ストアの決まりはよく変わる。表の日付が古ければ、出す前に出典の頁で確かめ直す。アカウントの登録・支払い・公開のボタンは人が行う。
