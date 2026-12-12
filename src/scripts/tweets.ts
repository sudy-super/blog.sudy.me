// X のスクリプト (widgets.js) が、`blockquote.twitter-tweet` を埋め込みに置き換える。
// 埋め込みの配色は作るときに決まり、作り直すと高さが変わってページの位置がずれるので、
// 明暗の両方を作っておき、ページの配色に合うほうだけを見せる (prose.scss の .tweet-embed)
export {};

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

const script = document.createElement('script');
script.src = 'https://platform.x.com/widgets.js';
script.async = true;
document.head.append(script);
