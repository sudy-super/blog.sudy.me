// X のスクリプト (https://platform.x.com/widgets.js) が window に足す値。src/scripts/tweets.ts が使う
interface Window {
  twttr?: {
    widgets: {
      // ページの中の `blockquote.twitter-tweet` を探して、埋め込みに置き換える
      load(): void;
    };
  };
}
