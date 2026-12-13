// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import { createLinkCardPlugin } from './src/lib/link-card.ts';
import { breaksPlugin, imageRowPlugin, imageWidthPlugin, listHeadingPlugin, mathPlugin, tableCaptionPlugin } from './src/lib/markdown.ts';

// 取得結果は書かない (保存するのは、公開した記事だけを読む scripts/post.mjs)
const linkCardPlugin = createLinkCardPlugin({ cacheFile: 'src/data/link-cards.json', save: false });

export default defineConfig({
  site: 'https://blog.sudy.me',
  trailingSlash: 'always',
  integrations: [sitemap()],
  devToolbar: { enabled: false },
  // 記事の画像は、画面に合う大きさを選べるよう複数の大きさを作る。幅を指定した画像 (![説明|300](./図.png)) は、その幅と 2 倍
  image: { layout: 'constrained', responsiveStyles: false },
  markdown: {
    processor: satteri({
      features: {
        math: true,
        gfm: {
          footnotes: {
            label: '注釈',
            // ↩ は端末によって絵文字で描かれる。U+FE0E を付けて文字の形を指定する (Zenn、pandoc と同じ)
            backContent: '\u21A9\uFE0E',
            backLabel: '本文の {reference} へ戻る',
          },
        },
      },
      // linkCardPlugin は、改行の処理より前に URL だけの段落を見分ける
      // imageRowPlugin は breaksPlugin のあと (行の区切りで、画像の行と説明文の行を見分ける)
      mdastPlugins: [linkCardPlugin, mathPlugin, breaksPlugin, tableCaptionPlugin, imageWidthPlugin, listHeadingPlugin, imageRowPlugin],
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      // 色を CSS の変数だけで出し、明暗は SCSS で決める
      defaultColor: false,
    },
  },
});
