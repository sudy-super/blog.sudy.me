import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { breaksPlugin, emojiPlugin, imageRowPlugin, imageWidthPlugin, listHeadingPlugin, mathPlugin, notePlugin, tableCaptionPlugin } from '../src/lib/markdown.ts';

// astro.config.mjs と同じ順
const render = async (md) =>
  (
    await markdownToHtml(md, {
      features: { gfm: true, math: true },
      mdastPlugins: [mathPlugin, breaksPlugin, tableCaptionPlugin, imageWidthPlugin, listHeadingPlugin, notePlugin],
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

test('※ で始まる段落は、2 行目以降を下げる注記になる', async () => {
  assert.match(await render('※1 つ目\n※2 つ目\n'), /^<p class="note">※1 つ目<br\s*\/?>\s*※2 つ目<\/p>/);
  assert.match(await render('- ※箇条書きの中\n\n  続き\n'), /<p class="note">※箇条書きの中<\/p>\s*<p>続き<\/p>/);
  assert.ok(!(await render('途中の※は変えない\n')).includes('note'));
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

// 組の中の画像は、入れ子の image-row で並べる。組の幅の基準に、組の中のすき間の合計を入れるので、組が違っても高さがそろう
test('画像の行を | で区切ると、区切った組ごとに 1 つの説明文が付く', async () => {
  const html = await renderRow('![](./square.png) ![](./square.png) ![](./wide.png) | ![](./tall.png) ![](./square.png)\n*前の 3 枚* *後の 2 枚*\n');
  assert.deepEqual([...html.matchAll(/<figcaption>(.*?)<\/figcaption>/g)].map((m) => m[1]), ['前の 3 枚', '後の 2 枚']);
  assert.match(html, /<figure style="flex: 3\.3333 1 1\.5rem"><div class="image-row">(<figure style="flex: [\d.]+"><img [^>]*><\/figure>){3}<\/div><figcaption>前の 3 枚/);
  assert.match(html, /<figure style="flex: 1\.75 1 0\.75rem"><div class="image-row">(<figure style="flex: [\d.]+"><img [^>]*><\/figure>){2}<\/div><figcaption>後の 2 枚/);
  assert.ok(!html.includes('|'));
});

test('1 枚だけの組と、複数枚の組を混ぜられる', async () => {
  const html = await renderRow('![](./wide.png) | ![](./tall.png) ![](./square.png)\n*1 枚* *2 枚*\n');
  assert.match(html, /<figure style="flex: 1\.3333"><img [^>]*><figcaption>1 枚<\/figcaption><\/figure><figure style="flex: 1\.75 1 0\.75rem">/);
});

test('| がなく、説明文が 1 つなら、並べた画像全体の説明文になる', async () => {
  const html = await renderRow('![](./wide.png) ![](./tall.png) ![](./square.png)\n*全体*\n');
  assert.equal(html.match(/<figcaption>/g).length, 1);
  assert.match(html, /<\/div><figcaption>全体<\/figcaption><\/figure><\/div>\s*$/);
});

// 画像ごとに、付いた説明文 (なければ null) を並べる
const captionsOf = (html) => html.split('<figure style="flex: ').slice(1).map((f) => f.match(/<figcaption>(.*?)<\/figcaption>/)?.[1] ?? null);

test('説明文の行を | で区切って空けると、そこの画像は説明文なしになる', async () => {
  const three = '![](./wide.png) ![](./tall.png) ![](./square.png)\n';
  assert.deepEqual(captionsOf(await renderRow(`${three}*A* | | *C*\n`)), ['A', null, 'C']);
  assert.deepEqual(captionsOf(await renderRow(`${three}| *B* |\n`)), [null, 'B', null]);
  assert.deepEqual(captionsOf(await renderRow('![](./wide.png) ![](./tall.png)\n*A* |\n')), ['A', null]);
  assert.deepEqual(captionsOf(await renderRow('![](./wide.png) ![](./tall.png)\n*A* | *B*\n')), ['A', 'B']);
});

test('組に分けた画像でも、説明文なしの組を作れる', async () => {
  const html = await renderRow('![](./wide.png) ![](./tall.png) | ![](./square.png)\n| *後*\n');
  assert.match(html, /<\/div><\/figure><figure style="flex: 1"><img [^>]*><figcaption>後<\/figcaption>/);
  assert.equal(html.match(/<figcaption>/g).length, 1);
});

test('空けた説明文も数に入れ、合わないときや、1 つの区切りに 2 つ書いたときは止まる', async () => {
  await assert.rejects(async () => renderRow('![](./wide.png) ![](./tall.png) ![](./square.png)\n*A* |\n'), /画像が 3 枚.*説明文が 2 つ/);
  await assert.rejects(async () => renderRow('![](./wide.png) ![](./tall.png)\n*A* *B* |\n'), /1 つの区切りに/);
});

test('説明文の数が合わないとき、| の片側に画像がないときは止まる', async () => {
  await assert.rejects(async () => renderRow('![](./wide.png) ![](./tall.png) ![](./square.png)\n*A* *B*\n'), /画像が 3 枚.*説明文が 2 つ/);
  await assert.rejects(async () => renderRow('![](./wide.png) ![](./tall.png) | ![](./square.png)\n*A* *B* *C*\n'), /2 組.*説明文が 3 つ/);
  await assert.rejects(async () => renderRow('![](./wide.png) ![](./tall.png) |\n*A*\n'), /\| の/);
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

const renderEmoji = async (md) => (await markdownToHtml(md, { mdastPlugins: [emojiPlugin] })).html;

test(':名前: は、GitHub と同じ名前の一覧で絵文字になる (本文、斜体、リンクの中)', async () => {
  assert.equal((await renderEmoji('すごい :index_pointing_at_the_viewer: :tada:\n')).trim(), '<p>すごい 🫵 🎉</p>');
  assert.match(await renderEmoji('*:+1:* [:smile:](https://example.com/)\n'), /<em>👍<\/em> <a href="https:\/\/example\.com\/">😄<\/a>/);
});

test('一覧にない名前や、名前ではない : の並び (時刻など) は、そのまま', async () => {
  // :b: (🅱️) や :100: (💯) のように一覧にある名前でも、前後が英数字なら単語の途中なので変えない
  assert.equal((await renderEmoji(':not_an_emoji: 12:30:45 a:b:c 1:100:2\n')).trim(), '<p>:not_an_emoji: 12:30:45 a:b:c 1:100:2</p>');
  assert.equal((await renderEmoji('前後が空白や日本語なら :b: と:100:は変わる\n')).trim(), '<p>前後が空白や日本語なら 🅱️ と💯は変わる</p>');
});

test('コードの中の :名前: は、絵文字にしない', async () => {
  const html = await renderEmoji('`:tada:`\n\n```\n:tada:\n```\n');
  assert.equal(html.match(/:tada:/g).length, 2);
  assert.ok(!html.includes('🎉'));
});

test('横に並べた画像の説明文の :名前: も、絵文字になる', async () => {
  const html = (await markdownToHtml('![](./wide.png) ![](./tall.png)\n*ラフ* *:index_pointing_at_the_viewer:*\n', { fileURL, mdastPlugins: [emojiPlugin, breaksPlugin, imageWidthPlugin, imageRowPlugin] })).html;
  assert.deepEqual([...html.matchAll(/<figcaption>(.*?)<\/figcaption>/g)].map((m) => m[1]), ['ラフ', '🫵']);
});

