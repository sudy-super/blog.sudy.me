// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import { createLinkCardPlugin } from './src/lib/link-card.ts';
import { breaksPlugin, mathPlugin } from './src/lib/markdown.ts';

// リンクカードの取得結果をファイルに書くのは、公開用のビルド (`astro build`) のときだけ。
// 開発サーバー (`astro dev`) は下書きも表示するので、書くと、下書きに書いた URL と題名がコミットするファイルに入る
const linkCardPlugin = createLinkCardPlugin({
  cacheFile: 'src/data/link-cards.json',
  save: process.argv[2] === 'build',
});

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
      mdastPlugins: [linkCardPlugin, mathPlugin, breaksPlugin],
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      // 色を CSS の変数だけで出し、明暗の切り替えを SCSS 側で決める
      defaultColor: false,
    },
  },
});
