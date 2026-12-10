// 公開用のビルド (dist/) を調べる。`npm test` が先に `astro build` を実行する。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const read = (file) => fs.readFileSync(file, 'utf8');
const dirs = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
const drafts = dirs('drafts');
const sitemaps = fs.readdirSync('dist').filter((f) => /^sitemap.*\.xml$/.test(f)).map((f) => path.join('dist', f));

test('確認用の下書きがある (下書きの検査が空振りしない)', () => {
  assert.ok(drafts.includes('syntax-check'));
  assert.ok(sitemaps.length > 0);
});

test('下書きは、公開用のビルドのどこにも現れない', () => {
  for (const slug of drafts) {
    assert.ok(!fs.existsSync(`dist/${slug}`), `dist/${slug} がある`);
    assert.ok(!fs.existsSync(`dist/og/${slug}.png`), `dist/og/${slug}.png がある`);
    for (const file of ['dist/index.html', 'dist/rss.xml', ...sitemaps])
      assert.ok(!read(file).includes(`/${slug}/`), `${file} に /${slug}/ がある`);
  }
});

test('トップページの title は blog | sudy', () => {
  assert.match(read('dist/index.html'), /<title>blog \| sudy<\/title>/);
});

test('公開用のビルドに、公開した記事ごとのページがある', () => {
  for (const slug of dirs('src/content/posts')) assert.ok(fs.existsSync(`dist/${slug}/index.html`), slug);
});
