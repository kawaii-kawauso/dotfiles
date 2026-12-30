# ストア公開の準備表

ストアの決まりは 2026-12-31 に出典の頁で確かめた。出す前に、もう一度確かめる。

## 待ち時間のある物（先に始める）

| 済 | やること | ストア | だれが | 待ち時間 | 出典 |
|---|---|---|---|---|---|
| [ ] | 開発者アカウントの登録と本人確認（費用がかかる） | 両方 | 人 | 登録時に確かめる | — |
| [ ] | 12人以上に、続けて14日間、クローズドテストに参加してもらう。2023-11-13 より後に作った個人のアカウントが対象 | Google | 人 | 14日 ＋ 本番の申請の審査が通常7日以内 | [テストの要件](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en) |
| [ ] | 有料の物を売るなら、契約・税・銀行口座の登録 | 両方 | 人 | 登録時に確かめる | — |
| [ ] | EU で配るなら、事業者かどうか（DSA のトレーダー）の申告 | Apple | 人 | 確認が済むまで EU で出せない | [Apple の要件](https://developer.apple.com/news/upcoming-requirements/) |

## 後から変えられない物

| 済 | 決めること | 注意 |
|---|---|---|
| [ ] | アプリの ID | Apple はビルドを上げた後は変えられない（[出典](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information)）。Google も公開後は変えられない |
| [ ] | Android の署名の鍵 | リポジトリに入れない。鍵とパスワードを、別々の2か所に控える |

## アプリの中に要る物

| 済 | 物 | いつ要る | 出典 |
|---|---|---|---|
| [ ] | プライバシーポリシーへのリンク（アプリの中とストアの両方） | いつも | [審査の指針 5.1.1](https://developer.apple.com/app-store/review/guidelines/) |
| [ ] | アカウントを消す入口 | アカウントを作れるとき | 同上、[Google の要件](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en) |
| [ ] | アカウントの削除を頼めるウェブの頁 | アカウントを作れるとき（Google） | 同上 |
| [ ] | 購入の復元 | 復元できる物を売るとき | 審査の指針 3.1.1 |
| [ ] | 月額の値段・期間・もらえる物の説明を、買う前に出す | 月額を売るとき | 審査の指針 3.1.2 |
| [ ] | ログインなしで使える部分 | アカウントが要らない機能があるとき | 審査の指針 5.1.1 |
| [ ] | ウェブの頁を包んだだけでない、アプリとしての役目 | いつも。スマホアプリ（Capacitor）は特に見られる | 審査の指針 4.2 |

## 組み立て

| 済 | 決まり | 出典 |
|---|---|---|
| [ ] | iPhone は Xcode 26 以降と iOS 26 の SDK で組み立てる | [Apple の要件](https://developer.apple.com/news/upcoming-requirements/) |
| [ ] | Android は API 36 以上を対象にする（新しいアプリと更新。2026-08-31 から） | [対象 API の要件](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en) |
| [ ] | 版とビルド番号を前より大きくする | `capacitor` の部品の `sync-native-version.mjs` |
| [ ] | アイコンと起動画面が見本のままでない | `capacitor` の部品のテスト |

## 画像（`store/images/` に置く名前）

| 済 | 名前 | 大きさ・形式 | ストア |
|---|---|---|---|
| [ ] | `icon-play.png` | 512×512、透明ありの PNG、1024KB まで | Google |
| [ ] | `feature-play.png` | 1024×500、透明なしの PNG | Google |
| [ ] | `play-01.png` から `play-08.png` | 2〜8枚。1080×1920 を4枚以上にすると、大きく紹介される対象になる | Google |
| [ ] | `iphone-01.png` から `iphone-10.png` | 1〜10枚。1206×2622・1179×2556 か、大きい画面の 1320×2868・1290×2796・1260×2736（縮めて使われる）。透明なし | Apple |
| [ ] | `ipad-01.png` から `ipad-10.png` | iPad でも配るときだけ。2064×2752 か 2048×2732、透明なし | Apple |

出典: [Google の画像](https://support.google.com/googleplay/android-developer/answer/9866151)、[Apple のスクリーンショット](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)。App Store のアイコンは、アプリの中の物が使われる。

## 申告

| 済 | 物 | 書き方 |
|---|---|---|
| [ ] | 集めるデータ（Apple の App のプライバシー、Google のデータ セーフティ） | `data-inventory.md` から写す |
| [ ] | 年齢区分の質問票 | アプリの中身と、広告・購入・人とのやり取りの有無で答える。機能を足したら答え直す |
| [ ] | 広告の有無 | 広告の部品を入れたら「あり」にする |

## 出す直前

| 済 | やること |
|---|---|
| [ ] | 実機の iPhone と Android で、初めての起動から主な操作までを通す |
| [ ] | 売る物があれば、試験用の購入で「買う・復元・返金」を通す |
| [ ] | ログインが要るなら、審査の人が使える見本のアカウントを用意し、サーバーを動かしておく |
| [ ] | サポートの連絡先の頁が開ける |
| [ ] | 申告と、実際にアプリが送る通信が同じ |
| [ ] | 公開のボタンを押す（人が行う） |

## 差し戻されたとき

日付・ストア・理由・直した物を1行で足す。同じ理由で2回止まらないようにする。

| 日付 | ストア | 理由 | 直した物 |
|---|---|---|---|
