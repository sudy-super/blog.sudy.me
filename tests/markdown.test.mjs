import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import { breaksPlugin, mathPlugin, tableCaptionPlugin } from '../src/lib/markdown.ts';

// astro.config.mjs と同じ順
const render = async (md) =>
  (await markdownToHtml(md, { features: { gfm: true, math: true }, mdastPlugins: [mathPlugin, breaksPlugin, tableCaptionPlugin] })).html;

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
