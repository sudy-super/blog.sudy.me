import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slugError } from '../src/lib/slug.ts';

test('英小文字、数字、ハイフン区切りの slug は使える', () => {
  for (const ok of ['a', 'per-layer-embeddings', 'ioai2024', '2026-review']) assert.equal(slugError(ok), null, ok);
});

test('使えない文字を含む slug は理由を返す', () => {
  for (const ng of ['', 'My-Post', 'a_b', 'a--b', '-a', 'a-', '日本語', 'a/b', 'a.md', 'a b'])
    assert.equal(typeof slugError(ng), 'string', ng);
});

test('ほかのページの URL と重なる slug は理由を返す', () => {
  for (const ng of ['404', 'index', 'og']) assert.equal(typeof slugError(ng), 'string', ng);
});
