import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepPhrases } from '../src/lib/og.ts';

const WJ = '⁠';
// 改行禁止の符号がない字と字の間で分ける。空白はそれ自体が 1 つになる (空白でも折り返せるので)
const units = (s) => s.split(new RegExp(`(?<!${WJ})(?=[^${WJ}])`, 'u')).map((u) => u.replaceAll(WJ, ''));

test('題名は、文節の切れ目と空白でだけ折り返せる', () => {
  assert.deepEqual(units(keepPhrases('混植フォントを作った話')), ['混植フォントを', '作った', '話']);
  assert.deepEqual(units(keepPhrases('Outfit と Noto')), ['Outfit', ' ', 'と', ' ', 'Noto']);
});

test('符号を除くと、元の題名に戻る (字を足したり消したりしない)', () => {
  const title = 'Per-Layer Embeddingsの中身 — 2 つの比較';
  assert.equal(keepPhrases(title).replaceAll(WJ, ''), title);
});
