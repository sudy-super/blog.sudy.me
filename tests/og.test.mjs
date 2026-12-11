import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderOgImage } from '../src/lib/og.ts';

const LONG = '【Morphological Inflection】国際人工知能オリンピックのサンプル問題を解いてみた！'.repeat(3);

for (const title of ['短い', 'Per-Layer Embeddingsの中身', LONG]) {
  test(`共有画像は 1200 x 630 の PNG になる: ${title.slice(0, 20)}`, async () => {
    const png = await renderOgImage(title);
    assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
  });
}
