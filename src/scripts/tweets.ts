// X の投稿の埋め込み。記事には引用 (本文、名前、日付) を出してある。
// X のスクリプト (widgets.js) は、読み込まれると `blockquote.twitter-tweet` を探して、埋め込みに置き換える。
// このファイルは、X の投稿がある記事でだけ読み込む ([slug].astro)

// export があるファイルは、独立したモジュールとして扱われる (ほかのスクリプトと、変数の名前がぶつからない)
export {};

// 埋め込みの配色は、作るときに決まり、あとから変えられない。配色を切り替えるたびに作り直すと、
// 作り直す間に埋め込みの高さが変わり、ページの位置がずれる。そこで、明るい配色と暗い配色の埋め込みを
// 最初から両方作っておき、ページの配色に合うほうだけを見せる (prose.scss の .tweet-embed)
for (const quote of document.querySelectorAll<HTMLElement>('blockquote.twitter-tweet')) {
  const holder = document.createElement('div');
  holder.className = 'tweet-embed';
  for (const theme of ['light', 'dark']) {
    const copy = quote.cloneNode(true) as HTMLElement;
    copy.dataset.theme = theme;
    const box = document.createElement('div');
    box.className = `tweet-embed__${theme}`;
    box.append(copy);
    holder.append(box);
  }
  quote.replaceWith(holder);
}

// 公式の読み込み方 (https://docs.x.com/x-for-websites/javascript-api/guides/set-up-x-for-websites) と同じく、スクリプトを 1 つ足す
const script = document.createElement('script');
script.src = 'https://platform.x.com/widgets.js';
script.async = true;
document.head.append(script);
