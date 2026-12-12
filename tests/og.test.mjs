import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { ensureOgImage, keepPhrases, ogFile, ogMismatch, readOgSource, renderOgImage, renderOgSvg, withOgSource } from '../src/lib/og.ts';

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'og-'));
});

test('共有画像は 1200 x 630 の PNG になる (長い題名でも)', async () => {
  for (const title of ['短い', '【Morphological Inflection】国際人工知能オリンピックのサンプル問題を解いてみた！'.repeat(3)]) {
    const png = await renderOgImage(title);
    assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  }
});

const WJ = '⁠';

test('題名は、文節の切れ目と空白でだけ折り返せ、符号を除くと元の題名に戻る', () => {
  // 改行禁止の符号がない、字と字の間で分ける
  const units = (s) => s.split(new RegExp(`(?<!${WJ})(?=[^${WJ}])`, 'u')).map((u) => u.replaceAll(WJ, ''));
  assert.deepEqual(units(keepPhrases('混植フォントを作った話')), ['混植フォントを', '作った', '話']);
  assert.deepEqual(units(keepPhrases('Outfit と Noto')), ['Outfit', ' ', 'と', ' ', 'Noto']);
  const title = 'Per-Layer Embeddingsの中身 — 2 つの比較';
  assert.equal(keepPhrases(title).replaceAll(WJ, ''), title);
});

// 描けない字は、フォントの「該当なし」の四角で描かれる。四角の path の命令の並び (座標を除く) は決まっている
const hasTofu = (svg) => [...svg.matchAll(/ d="([^"]*)"/g)].some((m) => m[1].replace(/[-\d.\s,]+/g, '').includes('MLLLLZMLLLZMLLLZMLLLZMLLLZ'));

// satori は、同じ名前のフォントを複数渡すと最初の 1 つしか使わないので、2 つ目以降のファイルの字が四角になりうる
test('複数のフォントのファイルにまたがる題名でも、どの字も四角にならない', async () => {
  assert.ok(!hasTofu(await renderOgSvg('A → B ≠ C ∞ ※ ★ ① ～ 髙橋 𠮷野')));
  assert.ok(!hasTofu(await renderOgSvg('Per-Layer Embeddingsの中身')));
});

test('フォントにない字 (絵文字など) が題名にあると、その字を示して失敗する', async () => {
  await assert.rejects(renderOgImage('絵文字 😀 の題名'), /😀/);
  await assert.rejects(renderOgImage('ギリシャ文字 α'), /α/);
});

// 書き込んだ部分 (iTXt) を取り除く。区切りは「長さ 4 バイト、種類 4 バイト、中身、検査の値 4 バイト」
const strip = (png) => {
  const parts = [png.subarray(0, 8)];
  for (let at = 8; at < png.length; ) {
    const end = at + 12 + png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) !== 'iTXt') parts.push(png.subarray(at, end));
    at = end;
  }
  return Buffer.concat(parts);
};

test('共有画像には、どの題名と、どの作り方から作ったかが書き込まれている', async () => {
  const png = await renderOgImage('記法の確認 & "引用符" と <山かっこ>');
  const source = readOgSource(png);
  assert.equal(source.title, '記法の確認 & "引用符" と <山かっこ>');
  assert.match(source.design, /^[0-9a-f]{12}$/);
  assert.equal(readOgSource(strip(png)), null);
});

test('ensureOgImage は、画像がないとき、題名が変わったとき、作り方が変わったときだけ作り直す', async () => {
  const file = ogFile(dir);
  assert.equal(await ensureOgImage(dir, '最初の題名'), true);
  const { mtimeMs } = await fs.stat(file);
  assert.equal(await ensureOgImage(dir, '最初の題名'), false);
  assert.equal((await fs.stat(file)).mtimeMs, mtimeMs);

  assert.equal(await ensureOgImage(dir, '変えた題名'), true);
  assert.equal(readOgSource(await fs.readFile(file)).title, '変えた題名');

  await fs.writeFile(file, withOgSource(strip(await fs.readFile(file)), { title: '変えた題名', design: '000000000000' }));
  assert.equal(await ensureOgImage(dir, '変えた題名'), true);
});

test('ogMismatch は、画像がない、書き込みがない、題名が古い、作り方が古いとき、その理由を返す', async () => {
  assert.match(await ogMismatch(dir, '題名'), /ありません/);
  await ensureOgImage(dir, '古い題名');
  assert.equal(await ogMismatch(dir, '古い題名'), null);
  assert.match(await ogMismatch(dir, '新しい題名'), /古い題名/);
  const png = strip(await fs.readFile(ogFile(dir)));
  await fs.writeFile(ogFile(dir), withOgSource(png, { title: '古い題名', design: '000000000000' }));
  assert.match(await ogMismatch(dir, '古い題名'), /作り方/);
  await fs.writeFile(ogFile(dir), png);
  assert.match(await ogMismatch(dir, '古い題名'), /情報がありません/);
});

test('題名の前後の空白は、比べない (公開した記事では Astro が取り除く)', async () => {
  await ensureOgImage(dir, '  空白のある題名  ');
  assert.equal(readOgSource(await fs.readFile(ogFile(dir))).title, '空白のある題名');
  assert.equal(await ensureOgImage(dir, '空白のある題名'), false);
});
