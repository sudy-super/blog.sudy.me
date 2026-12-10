# blog.sudy.me

Astro で作った個人ブログです。Markdown を書いて push すると、Cloudflare がビルドして公開します。

## 記事を書く

~~~sh
npm install            # 最初の 1 回だけ
npm run post:new my-post   # drafts/my-post/index.md ができる
npm run dev            # http://localhost:4321/ で下書きも表示される
~~~

`my-post` の部分が記事の URL (`blog.sudy.me/my-post/`) になります。英小文字、数字、ハイフンだけを使えます。

下書き (`drafts/`) は git の管理外なので、push されません。

## 公開する

~~~sh
npm run post:publish my-post   # src/content/posts/my-post/ へ移る
npm run build                  # リンクカードの情報を取得して保存する
git add -A && git commit -m "記事を足す" && git push
~~~

`post:publish` は、公開日 (`date`) が空なら今日の日付を入れます。書いてあれば触りません。題名が空の下書きは公開できません。

公開した記事を直すときは、`src/content/posts/` の中のファイルを直接直して push します。直した日を残すなら `updated` を手で書きます。

## 記事の項目

ファイルの先頭に書きます。ここにない項目を書くと、ビルドが失敗します。

| 項目 | 必須 | 内容 |
| --- | --- | --- |
| `title` | 必須 | 題名 |
| `date` | 公開する記事では必須 | 公開日。`2026-12-11` の形 |
| `updated` | 任意 | 更新日 |
| `image` | 任意 | 一覧のカードと、SNS で共有したときの画像 (e.g. `./cover.png`)。なければ題名から自動で作る |

## 記法

書き方の見本は `drafts/syntax-check/index.md` にあります。`npm run dev` を起動して http://localhost:4321/syntax-check/ を開くと、表示を確かめられます。

- 段落の中の改行は、そのまま改行として表示されます。
- 数式は `$...$` と `$$...$$` で書きます。数式に誤りがあると、ビルドが失敗します。
- 画像は記事と同じフォルダに置き、`![説明](./図.png)` と書きます。すぐ次の行に `*説明文*` と書くと、画像の説明文になります。
- URL だけの行は、リンクカードになります。相手のページの題名などは `src/data/link-cards.json` に保存され、次からは取得し直しません。取得し直したいときは、その URL の項目を消します。
- 折りたたみは `<details>` と `<summary>` で書きます。

## そのほかのコマンド

~~~sh
npm test        # ビルドして、テストを実行する
npm run check   # 型の検査
~~~
