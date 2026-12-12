// 公開用のビルド (dist/) を調べる。`npm test` が先に `astro build` を実行する
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const read = (file) => fs.readFileSync(file, 'utf8');
const dirs = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
const drafts = dirs('drafts');
const posts = dirs('src/content/posts');
const sitemaps = fs.readdirSync('dist').filter((f) => /^sitemap.*\.xml$/.test(f)).map((f) => path.join('dist', f));

test('下書きは、公開用のビルドのどこにも現れない', () => {
  // 空振りしないよう、確認用の下書きがあることを先に確かめる
  assert.ok(drafts.includes('syntax-check') && sitemaps.length > 0);
  for (const slug of drafts) {
    for (const file of [`dist/${slug}`, `dist/og/${slug}.png`, `dist/${slug}.md`]) assert.ok(!fs.existsSync(file), `${file} がある`);
    for (const file of ['dist/index.html', 'dist/rss.xml', ...sitemaps]) assert.ok(!read(file).includes(`/${slug}/`), `${file} に /${slug}/ がある`);
  }
  // 下書きを描画すると、その画像 (syntax-check の sample.png) が dist/_astro に出力される
  const assets = fs.existsSync('dist/_astro') ? fs.readdirSync('dist/_astro') : [];
  assert.deepEqual(assets.filter((f) => f.startsWith('sample.')), []);
});

test('公開した記事ごとに、ページと、書いたままの原稿 (/<slug>.md) がある', () => {
  for (const slug of posts) {
    assert.match(read(`dist/${slug}/index.html`), new RegExp(`<link rel="alternate" type="text/markdown" href="/${slug}.md"`));
    assert.equal(read(`dist/${slug}.md`), read(`src/content/posts/${slug}/index.md`), slug);
  }
});

test('記事のページには、題名の上に記事の一覧へ戻るリンク (すずめ) がある', () => {
  for (const slug of posts) {
    const html = read(`dist/${slug}/index.html`);
    assert.match(html, /<a class="home-link"[^>]* href="\/" aria-label="記事の一覧"/, slug);
    assert.ok(html.indexOf('class="home-link"') < html.indexOf('<h1'), slug);
  }
});

test('トップページの title は blog | sudy', () => {
  assert.match(read('dist/index.html'), /<title>blog \| sudy<\/title>/);
});
