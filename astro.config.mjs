// @ts-check
import fs from 'node:fs/promises';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import { createLinkCardPlugin } from './src/lib/link-card.ts';
import { breaksPlugin, emojiPlugin, imageRowPlugin, imageWidthPlugin, listHeadingPlugin, mathPlugin, notePlugin, tableCaptionPlugin } from './src/lib/markdown.ts';

// 取得結果は書かない (保存するのは、公開した記事だけを読む scripts/post.mjs)
const linkCardPlugin = createLinkCardPlugin({ cacheFile: 'src/data/link-cards.json', save: false });

// 記事の原稿 (/<slug>.md) に、文字コード付きの種類を付ける (Cloudflare の _headers)。
// Cloudflare は拡張子から text/markdown だけを付け、文字コードがないと、ブラウザが日本語の原稿を文字化けさせる。
// /*.md にすると存在しない .md の 404 のページまで Markdown と名乗るので、出力した原稿の URL ごとに書く
/** @type {import('astro').AstroIntegration} */
const markdownHeaders = {
  name: 'markdown-headers',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.md')).sort();
      const rules = files.map((f) => `/${f}\n  ! Content-Type\n  Content-Type: text/markdown; charset=utf-8\n`);
      await fs.writeFile(new URL('_headers', dir), rules.join('\n'));
    },
  },
};

export default defineConfig({
  site: 'https://blog.sudy.me',
  trailingSlash: 'always',
  integrations: [sitemap(), markdownHeaders],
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
      mdastPlugins: [linkCardPlugin, mathPlugin, emojiPlugin, breaksPlugin, tableCaptionPlugin, imageWidthPlugin, listHeadingPlugin, imageRowPlugin, notePlugin],
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      // 色を CSS の変数だけで出し、明暗は SCSS で決める
      defaultColor: false,
    },
  },
});
