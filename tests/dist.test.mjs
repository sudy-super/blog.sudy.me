// 公開用のビルド (dist/) を調べる。一時的な下書きと公開記事を置いてビルドし、終わったら消す
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createDraft, publishDraft } from '../scripts/post.mjs';

const read = (file) => fs.readFileSync(file, 'utf8');
const DRAFT = 'drafts/zz-test-draft';
const POST = 'src/content/posts/zz-test-post';

before(async () => {
  fs.mkdirSync(DRAFT);
  // 下書きを描画すると、その画像が dist/_astro に出力される
  fs.copyFileSync('src/assets/avatar.jpg', `${DRAFT}/zz-draft-image.jpg`);
  fs.writeFileSync(`${DRAFT}/index.md`, '---\ntitle: "下書き"\n---\n\n![図](./zz-draft-image.jpg)\n');
  // 公開記事は、ひな形に題名だけを書いて公開したもの (空の項目が残っていてもビルドが通ることを確かめる)
  const file = await createDraft('zz-test-post', 'drafts');
  fs.copyFileSync('src/assets/avatar.jpg', 'drafts/zz-test-post/zz-post-image.jpg');
  fs.copyFileSync('src/assets/avatar.jpg', 'drafts/zz-test-post/zz-post-image-2.jpg');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('title: ""', 'title: "公開した記事"') + '\n本文[^1]と、同じ注釈をもう一度[^1]。\n\n![幅を指定した画像|200](./zz-post-image.jpg)\n\n![](./zz-post-image.jpg) ![](./zz-post-image-2.jpg)\n*横並びの説明文 A* *横並びの説明文 B*\n\n[^1]: 注釈\n');
  await publishDraft('zz-test-post', 'drafts', 'src/content/posts', new Date(2026, 11, 12));
  execFileSync('node', ['scripts/post.mjs', 'og']);
  execFileSync('npx', ['astro', 'build', '--force'], { stdio: 'ignore' });
});

after(() => {
  for (const dir of [DRAFT, POST, 'drafts/zz-test-post']) fs.rmSync(dir, { recursive: true, force: true });
});

test('下書きは、公開用のビルドのどこにも現れない', () => {
  const sitemaps = fs.readdirSync('dist').filter((f) => /^sitemap.*\.xml$/.test(f)).map((f) => path.join('dist', f));
  for (const file of ['dist/zz-test-draft', 'dist/og/zz-test-draft.png', 'dist/zz-test-draft.md']) assert.ok(!fs.existsSync(file), `${file} がある`);
  for (const file of ['dist/index.html', 'dist/rss.xml', ...sitemaps]) assert.ok(!read(file).includes('zz-test-draft'), file);
  assert.deepEqual(fs.readdirSync('dist/_astro').filter((f) => f.startsWith('zz-draft-image')), []);
});

test('公開した記事には、ページと、共有画像と、書いたままの原稿 (/<slug>.md) がある', () => {
  assert.match(read('dist/zz-test-post/index.html'), /<link rel="alternate" type="text\/markdown" href="\/zz-test-post.md"/);
  assert.equal(read('dist/zz-test-post.md'), read(`${POST}/index.md`));
  assert.ok(fs.existsSync('dist/og/zz-test-post.png'));
  assert.match(read('dist/index.html'), /href="\/zz-test-post\/"/);
});

test('どのページにも、左上に記事の一覧へ戻るリンク (すずめ) がある', () => {
  for (const file of ['dist/index.html', 'dist/404.html', 'dist/zz-test-post/index.html'])
    assert.match(read(file), /<a class="home-link"[^>]* href="\/" aria-label="記事の一覧"/, file);
});

test('トップページの title は blog | sudy', () => {
  assert.match(read('dist/index.html'), /<title>blog \| sudy<\/title>/);
});

test('記事ページの題名と一覧の題名は、文節の間でだけ折り返せる (<wbr>)。文字は変わらない', () => {
  const h1 = read('dist/zz-test-post/index.html').match(/<h1[^>]*>(.*?)<\/h1>/s)[1];
  assert.equal(h1, '公開した<wbr>記事');
  assert.ok(read('dist/index.html').includes('公開した<wbr>記事</span>'));
});

test('幅を指定した画像は、その幅で表示され、その幅と 2 倍 (高解像度の画面向け) の画像が配られる', () => {
  const img = read('dist/zz-test-post/index.html').match(/<img [^>]*alt="幅を指定した画像"[^>]*>/)?.[0];
  assert.ok(img, '画像がない');
  assert.match(img, / width="200"/);
  const widths = [...img.matchAll(/ (\d+)w[,"]/g)].map((m) => Number(m[1]));
  assert.deepEqual(widths, [200, 400]);
});

test('注釈から本文へ戻るリンクの矢印は、絵文字ではなく文字として描かせる (↩ の後ろに U+FE0E)', () => {
  const backrefs = [...read('dist/zz-test-post/index.html').matchAll(/<a [^>]*data-footnote-backref[^>]*>(.*?)<\/a>/g)].map((m) => m[1]);
  assert.deepEqual(backrefs, ['\u21A9\uFE0E', '\u21A9\uFE0E<sup>2</sup>']);
});

test('同じ行に書いた画像は、公開用のビルドでも横に並び、画像ごとの説明文と、画面に合う大きさの画像が付く', () => {
  const row = read('dist/zz-test-post/index.html').match(/<div class="image-row">(.*?)<\/div>/s)?.[1];
  assert.ok(row, '横並びがない');
  const figures = [...row.matchAll(/<figure style="flex: 1">\s*<img [^>]*srcset="[^"]+"[^>]*>\s*<figcaption>(.*?)<\/figcaption>/gs)].map((m) => m[1]);
  assert.deepEqual(figures, ['横並びの説明文 A', '横並びの説明文 B']);
});

// Cloudflare は拡張子から種類を付けるが、.md には文字コードを付けない (text/markdown だけ)。
// 文字コードがないと、ブラウザが日本語の原稿を Shift_JIS などと取り違えて文字化けする
test('公開した記事の原稿 (/<slug>.md) には、文字コード付きの種類を返す (_headers)', () => {
  const headers = read('dist/_headers');
  assert.ok(headers.includes('/zz-test-post.md\n  ! Content-Type\n  Content-Type: text/markdown; charset=utf-8\n'), headers);
  // 存在しない .md の 404 のページまで Markdown と名乗らないよう、記事ごとの URL だけに付ける (/*.md は使わない)
  assert.ok(!/^\/\*\.md/m.test(headers), headers);
  assert.ok(!headers.includes('zz-test-draft'), headers);
});

