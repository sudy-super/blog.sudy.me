import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { ensureOgImage, ogFile, ogMismatch, readOgSource, renderOgImage, withOgSource } from '../src/lib/og.ts';

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'og-'));
});

// PNG から、書き込んだ部分 (iTXt) を取り除く。区切りは「長さ 4 バイト、種類 4 バイト、中身、検査の値 4 バイト」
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
  const source = readOgSource(await renderOgImage('記法の確認 & "引用符" と <山かっこ>'));
  assert.equal(source.title, '記法の確認 & "引用符" と <山かっこ>');
  assert.match(source.design, /^[0-9a-f]{12}$/);
});

test('書き込みのない PNG は、作り方が読めない', async () => {
  const png = await renderOgImage('題名');
  const stripped = strip(png);
  assert.ok(stripped.length < png.length);
  assert.equal(readOgSource(stripped), null);
});

test('保存した画像がないときは作り、題名が同じなら作り直さない', async () => {
  const file = ogFile(dir);
  assert.equal(await ensureOgImage(dir, '最初の題名'), true);
  assert.equal(readOgSource(await fs.readFile(file)).title, '最初の題名');
  const { mtimeMs } = await fs.stat(file);
  assert.equal(await ensureOgImage(dir, '最初の題名'), false);
  assert.equal((await fs.stat(file)).mtimeMs, mtimeMs);
});

test('題名を変えると、保存した画像を作り直す', async () => {
  await ensureOgImage(dir, '最初の題名');
  assert.equal(await ensureOgImage(dir, '変えた題名'), true);
  assert.equal(readOgSource(await fs.readFile(ogFile(dir))).title, '変えた題名');
});

test('作り方 (src/lib/og.ts かアイコン) が変わると、保存した画像を作り直す', async () => {
  await ensureOgImage(dir, '題名');
  // 前の作り方で作った画像に見せかける
  const old = withOgSource(strip(await fs.readFile(ogFile(dir))), { title: '題名', design: '000000000000' });
  await fs.writeFile(ogFile(dir), old);
  assert.match(await ogMismatch(dir, '題名'), /作り方/);
  assert.equal(await ensureOgImage(dir, '題名'), true);
  assert.equal(await ogMismatch(dir, '題名'), null);
});

test('ogMismatch は、画像がない、題名が古い、書き込みがないとき、その理由を返す', async () => {
  assert.match(await ogMismatch(dir, '題名'), /ありません/);
  await ensureOgImage(dir, '古い題名');
  assert.match(await ogMismatch(dir, '新しい題名'), /古い題名/);
  assert.equal(await ogMismatch(dir, '古い題名'), null);
  await fs.writeFile(ogFile(dir), strip(await fs.readFile(ogFile(dir))));
  assert.match(await ogMismatch(dir, '古い題名'), /情報がありません/);
});

test('題名の前後の空白は、比べない (公開した記事では Astro が取り除く)', async () => {
  await ensureOgImage(dir, '  空白のある題名  ');
  assert.equal(readOgSource(await fs.readFile(ogFile(dir))).title, '空白のある題名');
  assert.equal(await ogMismatch(dir, '空白のある題名'), null);
  assert.equal(await ensureOgImage(dir, '空白のある題名'), false);
});
