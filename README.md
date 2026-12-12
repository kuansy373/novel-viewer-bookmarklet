# Web小説一行化ブックマークレット

## 対応サイト
- **青空文庫・小説家になろう・カクヨム・アルファポリス**

## できること
- 小説本文を縦一行に表示し、自動スクロールで読むことができます。
- 文字サイズや色の変更ができます。
  - （右上、左上にうっすらとある`〇`や`□`、`△`ボタン）

> [!WARNING]
> 1. iOSでは自動スクロールとページ切り替えの挙動がうまくいかず、快適な利用は無理そうでした。
> 2. 自動スクロールでカクつきが発生する場合は、以下を試してみてください。
>   - Chromeを使う
>   - リフレッシュレートを60Hzにする
>   - `text-shadow`を付けない
>   - 常時自動スクロールスライダーバーに触れる

## 実行
ブックマークレットによる実行

- 方法: [bookmarklet-how-to.md](docs/bookmarklet-how-to.md)
  - ただしブラウザや端末によって違いがあるので、各自の方法を調べるのが確実です。

### bookmarklet-pages.js
<pre><code>javascript:(()=>{var s=document.createElement('script');s.src='https://cdn.jsdelivr.net/gh/kuansy373/novel-viewer-bookmarklet@1c6bf45cf27fbe647de4711eb3ce470370e49b5e/dist/bookmarklet-pages.js';s.onerror=()=>alert('読み込みに失敗しました');document.body.appendChild(s)})()
</code></pre>

### bookmarklet-blob.js
<pre><code>javascript:(()=>{var s=document.createElement('script');s.src='https://cdn.jsdelivr.net/gh/kuansy373/novel-viewer-bookmarklet@1c6bf45cf27fbe647de4711eb3ce470370e49b5e/dist/bookmarklet-blob.js';s.onerror=()=>alert('読み込みに失敗しました');document.body.appendChild(s)})()
</code></pre>

#### 二つの違い
- 小説タブを blob: URL で開くか GitHub Pages で開くかの違いです。
  - pages は blob の弱点である「タブ復帰時に `ERR_FILE_NOT_FOUND` となり、再表示できなくなることがある」問題を克服しています。
  - blob は保存したスタイルが小説サイトごとに分かれます。 pages は分かれません。

#### コードの変更について
- バグ修正、機能追加などをしていきます。
- pages と blob 、どちらもコミットハッシュで固定している（`@1c6bf4~`の部分）ので、変更が自動で反映されることはありません。

## スタイルのJSONについて
- プロパティについて
  - テキスト選択時の検索ショートカットを非表示にするには、`"searchConfigs": {}` と、キーを残したまま中身を空にします。
  - `themeColor` は、モバイル端末でアドレスバーの色の変更を有効にするかどうかの真偽値です。`true`にするとアドレスバーにBG色が反映されます。
    - しかし反映は不安定です。ブラウザのテーマをライトにする必要があるかもしれません。また、タブレット端末では反映されないかもしれません。
  - `fontFamily` にGoogle Fontsの名前（例: [URL](https://fonts.google.com/specimen/Rampart+One?lang=ja_Jpan&preview.lang=ja_Jpan)の該当部分 `Rampart+One` ）を指定すると、使用できます。
    - [Google Fonts 一覧](https://fonts.google.com/?lang=ja_Jpan&preview.layout=sample)
- 保存について
  - `localStorage` に保存されます。タブを閉じても保持されます。異なるサイト（オリジン）間では共有できません。
  - 保存時に指定しなかったプロパティは`null`で補完されます。`_base`の値で補完したい場合は、「保存済みJSON」タブの編集で`null`のプロパティごと削除したあとに`_base`を展開し、コピーして小説タブに戻ってSAVE入力欄から上書き保存します。

## 作ったきっかけ
- 「一行を読み終え、次の行を読むときに、読むべき行を見失ってしまう」ことが多く、読書に集中できなかったことがきっかけです。
- 「すべてを一行にしてしまえばいいのでは!?」と思い検索し、みもねる氏の記事｢[青空一行文庫ブックマークレット](https://qiita.com/mimonelu/items/26288a6347e958f500af)｣を見つけました。実際に使ってみて、画面スクロールが大変で読めないなと思ったのが最初で、そこからいろいろな機能を追加していきました。

## 作成にはAIを使用しています
- 質問: ChatGPT,Gemini
- コーディング: Claude Sonnet 4.6~5.5

## 免責
- 本ツールは現状有姿で提供されます。動作を保証するものではありません。
- 利用によって生じたいかなる損害についても、作者は責任を負いません。
- ご利用は自己責任でお願いします。
