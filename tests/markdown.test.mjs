import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { breaksPlugin, imageRowPlugin, imageWidthPlugin, listHeadingPlugin, mathPlugin, tableCaptionPlugin } from '../src/lib/markdown.ts';

// astro.config.mjs と同じ順
const render = async (md) =>
  (
    await markdownToHtml(md, {
      features: { gfm: true, math: true },
      mdastPlugins: [mathPlugin, breaksPlugin, tableCaptionPlugin, imageWidthPlugin, listHeadingPlugin],
    })
  ).html;

const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |\n';

test('数式の中に日本語をそのまま書くと失敗する ($10 から $20 を数式と取り違えない)', async () => {
  // 例外をその場で投げるので、async の関数で包んで受ける
  await assert.rejects(async () => render('本は $10 から $20 です\n'), /unicodeTextInMathMode/);
  await assert.rejects(async () => render('$損失 = x^2$\n'), /unicodeTextInMathMode/);
  assert.match(await render('$\\text{損失} = x^2$\n'), /class="katex"/);
});

test('段落の中の改行は、改行になる', async () => {
  assert.match(await render('1 行目\n2 行目\n'), /1 行目<br\s*\/?>\s*2 行目/);
});

test('表の直前の、斜体だけの段落は、表の説明文になる (空行がなくても、引用の中でも)', async () => {
  const html = await render(`本文。\n\n*表 1: **太字**と[リンク](https://example.com/)*\n\n${TABLE}`);
  assert.match(html, /<p class="table-caption">表 1: <strong>太字<\/strong>と<a href="https:\/\/example\.com\/">リンク<\/a><\/p>\s*<table>/);
  assert.ok(!html.includes('<em>'));
  assert.match(await render(`*表の説明文*\n${TABLE}`), /<p class="table-caption">表の説明文<\/p>\s*<table>\s*<thead>\s*<tr>\s*<th>a<\/th>/);
  assert.match(await render('> *引用の中*\n>\n> | x |\n> | --- |\n> | 1 |\n'), /<p class="table-caption">引用の中<\/p>\s*<table>/);
});

test('説明文の中の改行は、改行として出る', async () => {
  assert.match(await render(`*1 行目\n2 行目*\n\n${TABLE}`), /<p class="table-caption">1 行目<br\s*\/?>\s*2 行目<\/p>/);
});

test('表の直前でない斜体や、斜体のほかに文字がある段落は、説明文にしない', async () => {
  for (const md of [`${TABLE}\n*表のあと*\n`, `*斜体*\n\n間の本文。\n\n${TABLE}`, `*注:* この表は見本です。\n\n${TABLE}`, '*末尾の斜体*\n'])
    assert.ok(!(await render(md)).includes('table-caption'), md);
});

test('説明文の末尾の |数字 は画像の幅になり、説明文からは消える (Obsidian と同じ書き方)', async () => {
  assert.match(await render('![構造の図|300](./a.png)\n'), /<img src="\.\/a\.png" alt="構造の図" width="300">/);
  assert.match(await render('![|300](./a.png)\n'), /<img src="\.\/a\.png" alt="" width="300">/);
  // 画像の説明文 (次の行の斜体) とも組み合わせられる
  assert.match(await render('![|300](./a.png)\n*説明文*\n'), /<img src="\.\/a\.png" alt="" width="300"><br\s*\/?>\s*<em>説明文<\/em>/);
});

test('末尾が数字でない | は、説明文のまま残る', async () => {
  for (const alt of ['A|B', '幅|300px', '|', 'A | 300'])
    assert.match(await render(`![${alt}](./a.png)\n`), new RegExp(`alt="${alt.replace(/[|]/g, '\\|')}"`), alt);
  assert.ok(!(await render('![A|B](./a.png)\n')).includes('width='));
});

// 字下げした - だけの行 (書きかけの空の子の項目) は、Markdown の決まりでは、直前の行を見出しにする下線として読まれる
test('箇条書きの中の見出しは、ふつうの項目の文字に戻す (書きかけの空の項目で、項目が大きい見出しにならない)', async () => {
  const html = await render('- 講義\n  -\n- **演習**\n');
  assert.ok(!/<h\d/.test(html), html);
  assert.match(html, /<li>\s*(<p>)?講義(<\/p>)?\s*<\/li>/);
  assert.match(html, /<li><strong>演習<\/strong><\/li>/);
});

test('箇条書きの外の見出しは、そのまま (下線の書き方も、## の書き方も)', async () => {
  assert.match(await render('本文の見出し\n---\n'), /<h2>本文の見出し<\/h2>/);
  assert.match(await render('## 見出し\n'), /<h2>見出し<\/h2>/);
});

// 横に並べる画像は、縦横の比を読むので、一時的なフォルダに本物の画像を置く
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'image-row-'));
const fileURL = pathToFileURL(path.join(dir, 'index.md'));
for (const [name, width, height] of [['wide.png', 400, 300], ['tall.png', 300, 400], ['square.png', 200, 200]])
  await sharp({ create: { width, height, channels: 3, background: '#888' } }).png().toFile(path.join(dir, name));
const renderRow = async (md) =>
  (await markdownToHtml(md, { fileURL, mdastPlugins: [breaksPlugin, imageWidthPlugin, imageRowPlugin] })).html;

test('同じ行に書いた画像は、縦横の比に合わせた幅で横に並ぶ', async () => {
  const html = await renderRow('![](./wide.png) ![](./tall.png)\n');
  assert.match(html, /^<div class="image-row">/);
  assert.match(html, /<figure style="flex: 1\.3333"><img src="\.\/wide\.png" alt=""><\/figure>/);
  assert.match(html, /<figure style="flex: 0\.75"><img src="\.\/tall\.png" alt=""><\/figure>/);
  assert.ok(!html.includes('<p>'));
});

test('次の行に斜体を同じ数だけ並べると、画像ごとの説明文になる (中の装飾も残る)', async () => {
  const html = await renderRow('![](./wide.png) ![](./tall.png) ![](./square.png)\n*説明 A* *説明 **太字** B* *説明 C*\n');
  assert.deepEqual([...html.matchAll(/<figcaption>(.*?)<\/figcaption>/g)].map((m) => m[1]), ['説明 A', '説明 <strong>太字</strong> B', '説明 C']);
  assert.equal(html.match(/<figure /g).length, 3);
});

test('説明文の数が画像の数と違うと止まる', async () => {
  await assert.rejects(async () => renderRow('![](./wide.png) ![](./tall.png)\n*説明 A*\n'), /説明文が 1 つ/);
});

test('別の行に書いた画像、1 枚だけの画像、文字が混ざった行は、横に並べない', async () => {
  for (const md of ['![](./wide.png)\n![](./tall.png)\n', '![](./wide.png)\n*説明*\n', '![](./wide.png) と ![](./tall.png)\n'])
    assert.ok(!(await renderRow(md)).includes('image-row'), md);
});

test('幅を指定した画像は、横に並べても幅の指定が残る', async () => {
  assert.match(await renderRow('![|150](./wide.png) ![](./tall.png)\n'), /<img src="\.\/wide\.png" alt="" width="150">/);
});

test('横並びの行の前後に、空行なしで続けて書いた行があっても、横並びの行だけを並べる', async () => {
  const html = await renderRow('前の文\n![](./wide.png) ![](./tall.png)\n*説明 A* *説明 B*\n![|150](./square.png)\n![](./square.png)\n');
  // 前の文、横並び、続く 2 枚の画像の順に並ぶ
  assert.match(html, /^<p>前の文<\/p>\s*<div class="image-row">/);
  assert.deepEqual([...html.matchAll(/<figcaption>(.*?)<\/figcaption>/g)].map((m) => m[1]), ['説明 A', '説明 B']);
  const after = html.slice(html.indexOf('</div>'));
  assert.match(after, /<p><img src="\.\/square\.png" alt="" width="150"><br>\s*<img src="\.\/square\.png" alt=""><\/p>/);
});

test('同じ段落に横並びの行が 2 つあれば、それぞれ横に並べる', async () => {
  const html = await renderRow('![](./wide.png) ![](./tall.png)\n![](./square.png) ![](./wide.png)\n*説明 C* *説明 D*\n');
  assert.equal(html.match(/class="image-row"/g).length, 2);
  assert.deepEqual([...html.matchAll(/<figcaption>(.*?)<\/figcaption>/g)].map((m) => m[1]), ['説明 C', '説明 D']);
});

