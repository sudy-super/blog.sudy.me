// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import { createLinkCardPlugin } from './src/lib/link-card.ts';
import { breaksPlugin, mathPlugin, tableCaptionPlugin } from './src/lib/markdown.ts';

// Astro の中では、リンクカードの取得結果をファイルに書かない (保存済みの分を読み、ない分はその場で取得して表示する)。
// 開発サーバーは下書きも表示するので、書くと、下書きに書いた URL と題名がコミットするファイルに入る。
// 保存するのは、公開した記事だけを読む `npm run post:publish` と `npm run link-cards` (scripts/link-cards.mjs)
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
      // linkCardPlugin を先に置く: 改行の処理より前に、URL だけの段落を見分ける
      // tableCaptionPlugin は breaksPlugin のあと (先に置くと、説明文の中の改行が改行にならない)
      mdastPlugins: [linkCardPlugin, mathPlugin, breaksPlugin, tableCaptionPlugin],
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      // 色を CSS の変数だけで出し、明暗の切り替えを SCSS 側で決める
      defaultColor: false,
    },
  },
});
