// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import { createLinkCardPlugin } from './src/lib/link-card.ts';
import { breaksPlugin, mathPlugin, tableCaptionPlugin } from './src/lib/markdown.ts';

// 取得結果は書かない (保存するのは、公開した記事だけを読む scripts/post.mjs)
const linkCardPlugin = createLinkCardPlugin({ cacheFile: 'src/data/link-cards.json', save: false });

export default defineConfig({
  site: 'https://blog.sudy.me',
  trailingSlash: 'always',
  integrations: [sitemap()],
  devToolbar: { enabled: false },
  markdown: {
    processor: satteri({
      features: {
        math: true,
        gfm: { footnotes: { label: '注釈', backLabel: '本文の {reference} へ戻る' } },
      },
      // linkCardPlugin は、改行の処理より前に URL だけの段落を見分ける
      mdastPlugins: [linkCardPlugin, mathPlugin, breaksPlugin, tableCaptionPlugin],
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      // 色を CSS の変数だけで出し、明暗は SCSS で決める
      defaultColor: false,
    },
  },
});
