// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import { breaksPlugin, mathPlugin } from './src/lib/markdown.ts';

export default defineConfig({
  site: 'https://blog.sudy.me',
  trailingSlash: 'always',
  integrations: [sitemap()],
  markdown: {
    processor: satteri({
      features: { math: true },
      mdastPlugins: [mathPlugin, breaksPlugin],
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      // 色を CSS の変数だけで出し、明暗の切り替えを SCSS 側で決める
      defaultColor: false,
    },
  },
});
