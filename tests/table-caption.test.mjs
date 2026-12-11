import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import { breaksPlugin, tableCaptionPlugin } from '../src/lib/markdown.ts';

const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |\n';
// astro.config.mjs と同じ順で通す。改行のプラグインが先 (説明文を先に置き換えると、中の改行が処理されなくなる)
const render = async (md) => (await markdownToHtml(md, { features: { gfm: true }, mdastPlugins: [breaksPlugin, tableCaptionPlugin] })).html;

test('表の直前の、斜体だけの段落は、表の説明文になる', async () => {
  const html = await render(`本文。\n\n*表 1: **太字**と[リンク](https://example.com/)*\n\n${TABLE}\n続きの本文。\n`);
  assert.match(html, /<p class="table-caption">表 1: <strong>太字<\/strong>と<a href="https:\/\/example\.com\/">リンク<\/a><\/p>\s*<table>/);
  // 斜体の印は外す (説明文の見た目は、斜体ではなく専用の指定で付ける)
  assert.ok(!html.includes('<em>'));
  assert.match(html, /<p>続きの本文。<\/p>/);
});

test('説明文と表の間に空行がなくても、説明文になる', async () => {
  const html = await render(`*表の説明文*\n${TABLE}`);
  assert.match(html, /<p class="table-caption">表の説明文<\/p>\s*<table>/);
  // 説明文の行が、表の見出しの行に取り込まれていない
  assert.match(html, /<th>a<\/th>/);
});

test('表の直後の斜体の段落は、説明文にしない (説明文は表の上に書く)', async () => {
  const html = await render(`${TABLE}\n*表のあとの斜体。*\n`);
  assert.ok(!html.includes('table-caption'));
  assert.match(html, /<p><em>表のあとの斜体。<\/em><\/p>/);
});

test('表の直前でない斜体の段落は、そのまま', async () => {
  const html = await render(`*ただの斜体の段落。*\n\n間の本文。\n\n${TABLE}`);
  assert.ok(!html.includes('table-caption'));
  assert.match(html, /<p><em>ただの斜体の段落。<\/em><\/p>/);
});

test('斜体のほかに文字がある段落は、表の直前でも説明文にしない', async () => {
  const html = await render(`*注:* この表は見本です。\n\n${TABLE}`);
  assert.ok(!html.includes('table-caption'));
  assert.match(html, /<p><em>注:<\/em> この表は見本です。<\/p>/);
});

test('表のない記事の斜体の段落は、そのまま', async () => {
  const html = await render('*記事の末尾の斜体。*\n');
  assert.equal(html.trim(), '<p><em>記事の末尾の斜体。</em></p>');
});

test('引用の中の表にも、説明文を付けられる', async () => {
  const html = await render('> *引用の中の表の説明文*\n>\n> | x |\n> | --- |\n> | 1 |\n');
  assert.match(html, /<p class="table-caption">引用の中の表の説明文<\/p>\s*<table>/);
});

test('説明文の中の改行は、改行として出る', async () => {
  const html = await render(`*1 行目\n2 行目*\n\n${TABLE}`);
  assert.match(html, /<p class="table-caption">1 行目<br\s*\/?>\s*2 行目<\/p>/);
});
