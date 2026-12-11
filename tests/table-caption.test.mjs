import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import { breaksPlugin, tableCaptionPlugin } from '../src/lib/markdown.ts';

const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |\n';
// astro.config.mjs と同じ順で通す。改行のプラグインが先 (説明文を先に置き換えると、中の改行が処理されなくなる)
const render = async (md) => (await markdownToHtml(md, { features: { gfm: true }, mdastPlugins: [breaksPlugin, tableCaptionPlugin] })).html;

test('表の直後の、斜体だけの段落は、表の説明文になる', async () => {
  const html = await render(`${TABLE}\n*表 1: **太字**と[リンク](https://example.com/)*\n\n続きの本文。\n`);
  assert.match(html, /<\/table>\s*<p class="table-caption">表 1: <strong>太字<\/strong>と<a href="https:\/\/example\.com\/">リンク<\/a><\/p>/);
  // 斜体の印は外す (説明文の見た目は、斜体ではなく専用の指定で付ける)
  assert.ok(!html.includes('<em>'));
  assert.match(html, /<p>続きの本文。<\/p>/);
});

test('表の直後でない斜体の段落は、そのまま', async () => {
  const html = await render(`${TABLE}\n続きの本文。\n\n*ただの斜体の段落。*\n`);
  assert.ok(!html.includes('table-caption'));
  assert.match(html, /<p><em>ただの斜体の段落。<\/em><\/p>/);
});

test('斜体のほかに文字がある段落は、表の直後でも説明文にしない', async () => {
  const html = await render(`${TABLE}\n*注:* この表は見本です。\n`);
  assert.ok(!html.includes('table-caption'));
  assert.match(html, /<p><em>注:<\/em> この表は見本です。<\/p>/);
});

test('表のない場所の斜体の段落は、そのまま', async () => {
  const html = await render('*記事の先頭の斜体。*\n');
  assert.equal(html.trim(), '<p><em>記事の先頭の斜体。</em></p>');
});

test('引用の中の表にも、説明文を付けられる', async () => {
  const html = await render('> | x |\n> | --- |\n> | 1 |\n>\n> *引用の中の表の説明文*\n');
  assert.match(html, /<\/table>\s*<p class="table-caption">引用の中の表の説明文<\/p>/);
});

test('説明文の中の改行は、改行として出る', async () => {
  const html = await render(`${TABLE}\n*1 行目\n2 行目*\n`);
  assert.match(html, /<p class="table-caption">1 行目<br\s*\/?>\s*2 行目<\/p>/);
});
