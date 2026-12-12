import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { parseFrontmatter } from '@astrojs/internal-helpers/frontmatter';
import { createDraft, publishDraft, saveLinkCards, saveOgImages } from '../scripts/post.mjs';
import { isDateOnly, localDate } from '../src/lib/date.ts';
import { slugError } from '../src/lib/slug.ts';
import { readOgSource } from '../src/lib/og.ts';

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

test('createDraft は、書ける項目を全部、空の値で並べたひな形を作る', async () => {
  const file = await createDraft('hello', drafts);
  assert.equal(file, path.join(drafts, 'hello', 'index.md'));
  const { frontmatter } = parseFrontmatter(await fs.readFile(file, 'utf8'));
  assert.deepEqual(frontmatter, { title: '', date: null, updated: null, image: null });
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

test('記事の日付は、時刻のない形だけを認める', () => {
  assert.ok(isDateOnly(new Date('2026-12-11')));
  assert.ok(!isDateOnly(new Date('2026-12-11T00:30:00+09:00')));
  assert.ok(!isDateOnly(new Date('2026-12-11T09:00:00Z')));
});

test('slug は英小文字と数字のハイフン区切りで、ほかのページの URL と重ならない', () => {
  for (const ok of ['a', 'per-layer-embeddings', 'ioai2024', '2026-review']) assert.equal(slugError(ok), null, ok);
  for (const ng of ['', 'My-Post', 'a_b', 'a--b', '-a', 'a-', '日本語', 'a/b', 'a.md', 'a b', '404', 'index', 'og'])
    assert.equal(typeof slugError(ng), 'string', ng);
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

test('publishDraft は、複数行の題名の途中に日付を入れない', async () => {
  await writeDraft('multi', '---\ntitle: >-\n  長い\n  題名\n---\n本文\n');
  const out = await publishDraft('multi', drafts, posts, now);
  assert.equal(await fs.readFile(out, 'utf8'), '---\ntitle: >-\n  長い\n  題名\ndate: 2026-12-11\n---\n本文\n');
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

const servePage = async (title) => {
  const server = http.createServer((_, res) =>
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<title>${title}</title>`),
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
};

test('saveLinkCards は、公開した記事の URL だけの行を取得して保存する', async () => {
  const { server, url } = await servePage('相手のページ');
  const cacheFile = path.join(posts, '..', 'link-cards.json');
  await fs.writeFile(cacheFile, '{}\n');
  await fs.mkdir(path.join(posts, 'a'));
  await fs.writeFile(path.join(posts, 'a', 'index.md'), `---\ntitle: "A"\ndate: 2026-12-11\n---\n\n${url}\n\n- ${url}x\n`);
  await writeDraft('d', `---\ntitle: "下書き"\n---\n\n${url}draft\n`);
  try {
    await saveLinkCards(posts, cacheFile);
    // 本文の直下の URL だけ。箇条書きの中の URL と、下書きの URL は入らない
    assert.deepEqual(JSON.parse(await fs.readFile(cacheFile, 'utf8')), {
      [url]: { kind: 'card', url, title: '相手のページ', site: '127.0.0.1' },
    });
  } finally {
    server.close();
  }
});

test('publishDraft のあとに saveLinkCards を呼ぶと、公開した記事の URL が保存される', async () => {
  const { server, url } = await servePage('公開した記事が参照するページ');
  const cacheFile = path.join(posts, '..', 'link-cards.json');
  await fs.writeFile(cacheFile, '{}\n');
  await writeDraft('hello', `---\ntitle: "題名"\n---\n\n${url}\n`);
  try {
    await publishDraft('hello', drafts, posts, now);
    await saveLinkCards(posts, cacheFile);
    assert.deepEqual(Object.keys(JSON.parse(await fs.readFile(cacheFile, 'utf8'))), [url]);
  } finally {
    server.close();
  }
});

test('saveOgImages は、image のない記事の共有画像を、記事のフォルダに保存する', async () => {
  await writeDraft('plain', '---\ntitle: "題名 # 注ではない"\n---\n本文\n');
  await writeDraft('with-image', '---\ntitle: 画像あり\nimage: ./cover.png\n---\n本文\n');
  await writeDraft('untitled', '---\ntitle: ""\n---\n本文\n');
  const made = await saveOgImages(drafts);
  assert.deepEqual(made, [path.join(drafts, 'plain', 'og.png')]);
  assert.equal(readOgSource(await fs.readFile(made[0])).title, '題名 # 注ではない');
  // 2 回目は、題名が同じなので作らない
  assert.deepEqual(await saveOgImages(drafts), []);
});

test('saveOgImages は、Astro と同じ規則で題名を読む (# のあとは注釈、引用符の中の記号はそのまま)', async () => {
  await writeDraft('comment', '---\ntitle: 本当の題名 # 注釈\n---\n');
  await writeDraft('quote', "---\ntitle: 'It''s'\n---\n");
  await saveOgImages(drafts);
  assert.equal(readOgSource(await fs.readFile(path.join(drafts, 'comment', 'og.png'))).title, '本当の題名');
  assert.equal(readOgSource(await fs.readFile(path.join(drafts, 'quote', 'og.png'))).title, "It's");
});

