// 公開用のビルド (dist/) で、記事の原稿が /<slug>.md で返ることを調べる。`npm test` が先に `astro build` を実行する
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const posts = fs.readdirSync('src/content/posts', { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
const drafts = fs.readdirSync('drafts', { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

test('公開した記事の原稿は、/<slug>.md に、書いたままの中身で出力される', () => {
  for (const slug of posts) {
    assert.equal(fs.readFileSync(`dist/${slug}.md`, 'utf8'), fs.readFileSync(`src/content/posts/${slug}/index.md`, 'utf8'), slug);
    // 記事のページの head に、原稿の場所を示す
    assert.match(fs.readFileSync(`dist/${slug}/index.html`, 'utf8'), new RegExp(`<link rel="alternate" type="text/markdown" href="/${slug}.md"`));
  }
});

test('下書きの原稿は出力されない', () => {
  for (const slug of drafts) assert.ok(!fs.existsSync(`dist/${slug}.md`), `dist/${slug}.md がある`);
});

// 配るときの種類 (text/markdown) は、Cloudflare の静的ファイルの配信が、拡張子から自動で付ける (wrangler dev で確かめた)。
// _headers で .md に一律に付けると、存在しない .md の 404 のページ (HTML) まで Markdown と名乗るので、付けない
test('_headers で、.md に種類を一律に付けていない', () => {
  assert.ok(!fs.existsSync('public/_headers') || !/\.md/.test(fs.readFileSync('public/_headers', 'utf8')));
});
