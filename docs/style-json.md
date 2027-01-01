# スタイルJSONについて
<details>
<summary>デフォルトのスタイル</summary>

```json
{
  "backgroundColor": "#ffffff",
  "color": "#000000",
  "themeColor": false,
  "fontFamily": "Noto Serif JP",
  "fontSize": "23px",
  "fontWeight": "400",
  "letterSpacing": "40%",
  "textShadow": 0,
  "translateX": "0vw",
  "textOrientation": "mixed",
  "scrollSettings": {
    "right": false,
    "left": false,
    "shadow": 0,
    "opacity": 100,
    "border": true,
    "colorIn": false,
    "position": 10,
    "width": 70,
    "speedScale": 15,
    "showThumb": true
  },
  "searchConfigs": {
    "label:query": [
      "日本語訳:日本語訳",
      "自由検索:",
      "栞をはさむ:",
      "とは？:意味 読み方",
      "どこ？:どこ",
      "だれ？:だれ"
    ],
    "side:offsetY": [
      "left:0",
      "left:40",
      "left:80",
      "right:0",
      "right:40",
      "right:80"
    ],
    "engine": [
      "https://www.google.com/search?q=",
      "https://www.google.com/search?q=",
      "https://www.google.com/search?q=",
      "https://www.google.com/search?q=",
      "https://www.google.com/search?q=",
      "https://www.google.com/search?q="
    ]
  }
}
```

</details>

- `INIT`にStyleをセットしていない状態でページを再読み込みすることでデフォルトに戻せます。

## 保存
- `localStorage`に保存します。サイトのデータを削除したり、ブラウザをアンインストールしたりすると削除されます。
- ブックマークレットコードを最新に更新すると、古いバージョンのときに保存したJSONを正しく扱えなくなる可能性があります。この場合はなるべく[リリースノート](https://github.com/kuansy373/novel-viewer-bookmarklet/releases)に対応を書きますが、お気に入りだった色が失われたくないなどがあればメモ帳などにコピペしておくことをお勧めします。

## プロパティ
- `themeColor` は、モバイル端末でアドレスバーの色の変更を有効にするかどうかの真偽値です。`true`にするとアドレスバーにBG色が反映されます。
  - ブラウザのテーマをライトにする必要があるかもしれません。
  - 端末やブラウザによっては反映されないかもしれません。
  - 切り替えチェックボックスは用意していないので、「SAVE」→「編集」から`false`を`true`に書き換え、「保存」し「APPLY」するか、「コピー」し`反映するJSONを貼り付け`入力欄に貼り付けて「APPLY」してください。
---
- `fontFamily` にGoogle Fontsの名前（例: `Rampart+One`など、[URL](https://fonts.google.com/specimen/Rampart+One)の該当部分）を指定すると、使用できます。
  - [Google Fonts 一覧](https://fonts.google.com/?lang=ja_Jpan&preview.layout=sample)
- `serif`, `sans-serif`は端末（OS）の明朝体、ゴシック体で、`Noto Serif JP`, `Noto Sans JP`は Google Fonts の明朝体、ゴシック体です。Google Fonts はネットワーク通信で外部から読み込むものなので、初期表示時に適用前の文字がチラつくことがあります。外部から読み込まない`serif`, `sans-serif`で問題なければこれを使用し、なにか問題があれば Google Fonts を使用してください。デフォルトは明朝体を確実に適用するために`Noto Serif JP`にしています。
---
- テキスト選択解除時のボタン及びインプット要素を非表示にするには、`"searchConfigs": {}` と、キーを残したまま中身を空にします。
- `label`を空にしたり1文字にするとボタンが小さくなるので、誤タップの対策にできます。
- `"searchConfigs"`の`"label:query"`で、
  - `query` あり で 検索ボタン
  - `query` なし で 検索インプット（「自由検索」でなくても可）
  - `query` なし で `label`が`栞をはさむ`のとき、検索ではなく、本文とスクロール位置の保存インプットになります。
    - 保存したものは、[dist/bookmarklets.html](https://kuansy373.github.io/novel-viewer-bookmarklet/dist/bookmarks.html)から表示、削除できます。この保存も`localStorage`です。
---
- 保存時に指定しなかったプロパティは`null`で補完されます。`null`はAPPLYしたとき既存のスタイルを変更しません。
---
- 「保存済みStyle一覧」タブの`_base`は、すべての保存済み`Style`のうち、最頻値であるプロパティを抜き出したものです。
  - ただし`background-color`と`color`は抜き出さないようにしています。
