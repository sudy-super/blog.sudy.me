// X の投稿の埋め込み。記事には引用 (本文、名前、日付) を出してある。
// X のスクリプト (widgets.js) は、読み込まれると `blockquote.twitter-tweet` を探して、埋め込みに置き換える。
// このファイルは、X の投稿がある記事でだけ読み込む ([slug].astro)

// export があるファイルは、独立したモジュールとして扱われる (ほかのスクリプトと、変数の名前がぶつからない)
export {};

const root = document.documentElement;

// 配色を切り替えたら、埋め込みを作り直す。置き換えられる前の引用を、置く場所と一緒に控えておく
const tweets = [...document.querySelectorAll<HTMLElement>('blockquote.twitter-tweet')].map((quote) => {
  const holder = document.createElement('div');
  holder.className = 'tweet-embed';
  quote.replaceWith(holder);
  return { holder, quote };
});

// 控えた引用の写しを置く。埋め込みの配色は、引用の data-theme で決まる
function placeQuotes() {
  for (const { holder, quote } of tweets) {
    const copy = quote.cloneNode(true) as HTMLElement;
    copy.dataset.theme = root.dataset.theme;
    holder.replaceChildren(copy);
  }
}

placeQuotes();

// 公式の読み込み方 (https://docs.x.com/x-for-websites/javascript-api/guides/set-up-x-for-websites) と同じく、スクリプトを 1 つ足す
const script = document.createElement('script');
script.src = 'https://platform.x.com/widgets.js';
script.async = true;
script.addEventListener('load', () => {
  // ブログの配色を切り替えたら、引用に戻して、新しい配色で埋め込みに変え直す
  new MutationObserver(() => {
    placeQuotes();
    window.twttr!.widgets.load();
  }).observe(root, { attributeFilter: ['data-theme'] });
});
document.head.append(script);
