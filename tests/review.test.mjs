// 最終の点検で見つかった問題の再発を防ぐテスト
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import { createLinkCardPlugin } from '../src/lib/link-card.ts';
import { mathPlugin } from '../src/lib/markdown.ts';
import { renderOgImage, renderOgSvg } from '../src/lib/og.ts';
import { isDateOnly } from '../src/lib/date.ts';

const read = (file) => fs.readFileSync(file, 'utf8');
// プラグインに非同期のものがあると Promise が返る。型は同期の形になっているので、Promise.resolve で受ける
const render = (source, plugins) =>
  Promise.resolve(markdownToHtml(source, { features: { math: true }, mdastPlugins: plugins })).then((r) => r.html);

test('公開用のビルドは、下書きを読まない (下書きの画像やリンク先が出力や取得結果に入らない)', () => {
  // syntax-check の画像 (sample.png) は、下書きを描画したときだけ dist/_astro に出力される
  const assets = fs.existsSync('dist/_astro') ? fs.readdirSync('dist/_astro') : [];
  assert.deepEqual(assets.filter((f) => f.startsWith('sample.')), []);
});

test('数式の中に日本語をそのまま書くと、ビルドが失敗する ($10 から $20 を数式と取り違えない)', async () => {
  // 数式の処理は例外をその場で投げるので、async の関数で包んで受ける
  await assert.rejects(async () => render('本は $10 から $20 です\n', [mathPlugin]), /unicodeTextInMathMode/);
  await assert.rejects(async () => render('$損失 = x^2$\n', [mathPlugin]), /unicodeTextInMathMode/);
  assert.match(await render('$\\text{損失} = x^2$\n', [mathPlugin]), /class="katex"/);
});

test('リンクカードになるのは、本文の直下の URL だけの行 (箇条書き、引用、脚注の中は対象外)', async () => {
  const url = Object.keys(JSON.parse(read('src/data/link-cards.json')))[0];
  assert.ok(url, '取得結果に 1 件以上あること');
  const plugin = createLinkCardPlugin({ cacheFile: 'src/data/link-cards.json', save: false });
  const html = await render(`${url}\n\n- ${url}\n\n> ${url}\n\n注[^1]\n\n[^1]: ${url}\n`, [plugin]);
  assert.equal(html.match(/class="link-card"/g)?.length, 1);
});

test('日付は、時刻のない形だけを認める', () => {
  assert.ok(isDateOnly(new Date('2026-12-11')));
  assert.ok(!isDateOnly(new Date('2026-12-11T00:30:00+09:00')));
  assert.ok(!isDateOnly(new Date('2026-12-11T09:00:00Z')));
});

// 描けない字は、フォントが持つ「該当なし」の絵 (四角) で描かれる。四角は、外枠と中の 4 つの部分からなる図形で、
// path の命令の並び (座標を除いたもの) が決まっている
const TOFU = 'MLLLLZMLLLZMLLLZMLLLZMLLLZ';
const hasTofu = (svg) => [...svg.matchAll(/ d="([^"]*)"/g)].some((m) => m[1].replace(/[-\d.\s,]+/g, '').includes(TOFU));

// satori は、同じ名前のフォントを複数渡すと最初の 1 つしか使わない。題名の字が複数のファイルにまたがるときに、
// 2 つ目以降のファイルの字が四角になる。字をまとめて 1 つの題名に入れて確かめる
test('共有画像は、複数のフォントのファイルにまたがる題名でも、どの字も四角にならない', async () => {
  assert.ok(!hasTofu(await renderOgSvg('A → B ≠ C ∞ ※ ★ ① ～ 髙橋 𠮷野')));
  assert.ok(!hasTofu(await renderOgSvg('Per-Layer Embeddingsの中身')));
  assert.ok(!hasTofu(await renderOgSvg('【Morphological Inflection】国際人工知能オリンピックのサンプル問題を解いてみた！')));
});

test('共有画像は、フォントにない字 (絵文字など) が題名にあると失敗する', async () => {
  await assert.rejects(renderOgImage('絵文字 😀 の題名'), /😀/);
  await assert.rejects(renderOgImage('ギリシャ文字 α'), /α/);
});

test('表は、スクリプトなしでもページを横に広げない指定になっている', () => {
  const css = read('src/styles/prose.scss');
  assert.match(css, /table \{[^}]*display: block;[^}]*overflow-x: auto;/s);
});

test('表のマスの中の数式には、幅の上限と負の余白を付けない (付けると、列でいちばん幅の広い式の右端が切れる)', () => {
  const css = read('src/styles/prose.scss');
  // 文中の数式を入れ物の幅に抑える指定 (max-width と、添字のための負の余白) の対象から、表のマスの中を外してある
  const rule = css.match(/\n  ([^\n{]*\.katex[^\n{]*) \{\n    display: inline-block;\n    max-width: 100%;/);
  assert.ok(rule, '文中の数式を入れ物の幅に抑える指定が見つからない');
  assert.match(rule[1], /:not\(:is\(th, td\) \*\)/);
});

test('目次は、折りたためる要素で、題名と本文の間に置く (狭い画面では、そのまま本文の前に出る)', () => {
  const page = read('src/pages/[slug].astro');
  const header = page.indexOf('</header>');
  const toc = page.indexOf('<details class="toc" open>');
  const prose = page.indexOf('<div class="prose">');
  assert.ok(header < toc && toc < prose, '目次が、題名と本文の間にない');
  // 狭い画面で、目次を消さない
  const narrow = page.slice(page.indexOf('@media (max-width: #{$toc-breakpoint'));
  assert.match(narrow, /\.toc-rail \{\s*position: static;/);
  assert.ok(!/\.toc(-rail)? \{[^}]*display: none/.test(page), '目次を消す指定がある');
});

test('表のマスの中の文は折り返す (狭い画面で、表がすぐ横に動かないように)', () => {
  const css = read('src/styles/prose.scss');
  const table = css.match(/\n  table \{[^}]*\}/)[0];
  assert.ok(!/white-space: nowrap/.test(table), '表に、折り返さない指定がある');
});

test('.gitignore は、深い階層の同名のフォルダ (slug が tasks の記事など) を外さない', () => {
  for (const line of ['/dist', '/tasks', '/node_modules']) assert.ok(read('.gitignore').split('\n').includes(line), line);
});

// 開発サーバーは下書きも表示する。下書きに書いた URL と題名が、コミットするファイルに入ってはいけない
test('リンクカードの取得結果は、保存を指定したとき (公開用のビルド) だけファイルに書く', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-cards-'));
  const page = '<title>下書きで参照したページ</title>';
  const server = http.createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  try {
    for (const [save, expected] of [[false, {}], [true, { [url]: { url, title: '下書きで参照したページ', site: '127.0.0.1' } }]]) {
      const cacheFile = path.join(dir, `${save}.json`);
      fs.writeFileSync(cacheFile, '{}\n');
      const html = await render(`${url}\n`, [createLinkCardPlugin({ cacheFile, save })]);
      assert.match(html, /class="link-card"/, 'どちらの場合も、カードは表示される');
      assert.deepEqual(JSON.parse(read(cacheFile)), expected, `save: ${save}`);
    }
  } finally {
    server.close();
  }
});
