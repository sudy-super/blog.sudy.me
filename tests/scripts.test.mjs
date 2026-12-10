import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { createDraft } from '../scripts/new-post.mjs';
import { localDate, publishDraft } from '../scripts/publish-post.mjs';

let drafts;
let posts;
const now = new Date(2026, 11, 11, 1, 0); // 手元の時刻で 12 月 11 日の午前 1 時

beforeEach(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-'));
  drafts = path.join(root, 'drafts');
  posts = path.join(root, 'posts');
  await fs.mkdir(drafts);
  await fs.mkdir(posts);
});

const writeDraft = async (slug, body) => {
  await fs.mkdir(path.join(drafts, slug));
  await fs.writeFile(path.join(drafts, slug, 'index.md'), body);
};

test('createDraft は題名が空のひな形を作る', async () => {
  const file = await createDraft('hello', drafts);
  assert.equal(file, path.join(drafts, 'hello', 'index.md'));
  assert.equal(await fs.readFile(file, 'utf8'), '---\ntitle: ""\n---\n');
});

test('createDraft は、すでにある slug と使えない slug では何も作らない', async () => {
  await createDraft('hello', drafts);
  await assert.rejects(createDraft('hello', drafts));
  await assert.rejects(createDraft('og', drafts));
  await assert.rejects(createDraft('My_Post', drafts));
  assert.deepEqual(await fs.readdir(drafts), ['hello']);
});

test('localDate は手元の日付を返す (UTC に換算しない)', () => {
  assert.equal(localDate(now), '2026-12-11');
  assert.equal(localDate(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('publishDraft は下書きをフォルダごと移し、日付がなければ今日を入れる', async () => {
  await writeDraft('hello', '---\ntitle: "題名"\n---\n本文\n');
  await fs.writeFile(path.join(drafts, 'hello', 'fig.png'), 'png');
  const out = await publishDraft('hello', drafts, posts, now);
  assert.equal(out, path.join(posts, 'hello', 'index.md'));
  assert.equal(await fs.readFile(out, 'utf8'), '---\ntitle: "題名"\ndate: 2026-12-11\n---\n本文\n');
  assert.deepEqual((await fs.readdir(path.join(posts, 'hello'))).sort(), ['fig.png', 'index.md']);
  assert.deepEqual(await fs.readdir(drafts), []);
});

test('publishDraft は、書いてある日付に触らない', async () => {
  const src = '---\ntitle: "旧"\ndate: 2024-04-18\nupdated: 2024-05-01\n---\n本文\n';
  await writeDraft('old', src);
  const out = await publishDraft('old', drafts, posts, now);
  assert.equal(await fs.readFile(out, 'utf8'), src);
});

test('publishDraft は、値が空の date に今日を入れる', async () => {
  await writeDraft('empty', '---\ntitle: "題名"\ndate:\n---\n本文\n');
  const out = await publishDraft('empty', drafts, posts, now);
  assert.equal(await fs.readFile(out, 'utf8'), '---\ntitle: "題名"\ndate: 2026-12-11\n---\n本文\n');
});

test('publishDraft は、本文に date: と書いてあっても項目とは見なさない', async () => {
  await writeDraft('body', '---\ntitle: "題名"\n---\ndate: 2020-01-01 と本文に書く\n');
  const out = await publishDraft('body', drafts, posts, now);
  assert.equal(await fs.readFile(out, 'utf8'), '---\ntitle: "題名"\ndate: 2026-12-11\n---\ndate: 2020-01-01 と本文に書く\n');
});

test('publishDraft は、題名が空の下書きを移さない', async () => {
  for (const [slug, title] of [['a', 'title: ""'], ['b', "title: ''"], ['c', 'title:'], ['d', 'title: "  "']]) {
    await writeDraft(slug, `---\n${title}\n---\n本文\n`);
    await assert.rejects(publishDraft(slug, drafts, posts, now), slug);
  }
  assert.deepEqual((await fs.readdir(drafts)).sort(), ['a', 'b', 'c', 'd']);
  assert.deepEqual(await fs.readdir(posts), []);
});

test('publishDraft は、公開先に同じ slug があるとき、下書きがないとき、slug が使えないときに何も変えない', async () => {
  await writeDraft('dup', '---\ntitle: "下書き"\n---\n');
  await fs.mkdir(path.join(posts, 'dup'));
  await fs.writeFile(path.join(posts, 'dup', 'index.md'), '公開済み');
  await assert.rejects(publishDraft('dup', drafts, posts, now));
  await assert.rejects(publishDraft('missing', drafts, posts, now));
  await assert.rejects(publishDraft('../dup', drafts, posts, now));
  assert.equal(await fs.readFile(path.join(posts, 'dup', 'index.md'), 'utf8'), '公開済み');
  assert.equal(await fs.readFile(path.join(drafts, 'dup', 'index.md'), 'utf8'), '---\ntitle: "下書き"\n---\n');
});
