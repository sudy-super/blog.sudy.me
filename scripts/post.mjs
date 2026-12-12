// 記事の操作。npm run post:new / post:publish / link-cards / og から呼ぶ
import fs from 'node:fs/promises';
import path from 'node:path';
// Astro と同じ読み方。自分で読むと引用符や `#` の扱いが食い違い、ビルドが確かめる題名とかみ合わなくなる
import { parseFrontmatter } from '@astrojs/internal-helpers/frontmatter';
import { markdownToHtml } from 'satteri';
import { localDate } from '../src/lib/date.ts';
import { createLinkCardPlugin } from '../src/lib/link-card.ts';
import { ensureOgImage } from '../src/lib/og.ts';
import { slugError } from '../src/lib/slug.ts';

const POSTS = 'src/content/posts';
const LINK_CARDS = 'src/data/link-cards.json';

const checkSlug = (slug) => {
  const error = slugError(slug ?? '');
  if (error) throw new Error(error);
};

// 書ける項目を全部並べる。空のままでよい (公開日は post:publish が入れる)
const TEMPLATE = `---
# 記事の URL は、このフォルダの名前で決まる (blog.sudy.me/<フォルダの名前>/)
title: ""
# 公開日。空なら、公開したときに今日の日付が入る (e.g. 2026-12-13)
date:
# 更新日。公開した記事を直したときに書く (e.g. 2026-12-20)
updated:
# 一覧のカードと SNS の共有画像に使う画像 (e.g. ./cover.png)。空なら、題名から作る
image:
---

`;

const posts = async (dir) =>
  (await fs.readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name));

export async function createDraft(slug, draftsDir) {
  checkSlug(slug);
  const dir = path.join(draftsDir, slug);
  // recursive を付けないので、すでにあるフォルダでは失敗し、上書きしない
  await fs.mkdir(dir).catch((e) => {
    throw e.code === 'EEXIST' ? new Error(`${dir} はすでにあります`) : e;
  });
  const file = path.join(dir, 'index.md');
  await fs.writeFile(file, TEMPLATE);
  return file;
}

// 下書きをフォルダごと移す。日付がなければ今日を入れる
export async function publishDraft(slug, draftsDir, postsDir, now) {
  checkSlug(slug);
  const from = path.join(draftsDir, slug);
  const to = path.join(postsDir, slug);
  const file = path.join(from, 'index.md');
  const source = await fs.readFile(file, 'utf8').catch((e) => {
    throw e.code === 'ENOENT' ? new Error(`下書き ${file} がありません`) : e;
  });
  const { frontmatter, rawFrontmatter } = parseFrontmatter(source);
  if (!rawFrontmatter) throw new Error(`${file} の先頭に記事の項目 (--- で囲んだ部分) がありません`);
  if (typeof frontmatter.title !== 'string' || !frontmatter.title.trim()) throw new Error('title が空です。題名を書いてから公開してください');
  if (await fs.stat(to).catch(() => null)) throw new Error(`${to} はすでにあります`);

  if (!frontmatter.date) {
    const date = `date: ${localDate(now)}`;
    // 空の date: の行は置き換え、なければ記事の項目の末尾に足す
    const head = /^date:[ \t]*$/m.test(rawFrontmatter)
      ? rawFrontmatter.replace(/^date:[ \t]*$/m, date)
      : `${rawFrontmatter.replace(/\n$/, '')}\n${date}\n`;
    await fs.writeFile(file, `---${head}---${source.slice(`---${rawFrontmatter}---`.length)}`);
  }
  await fs.rename(from, to);
  return path.join(to, 'index.md');
}

// 公開した記事の URL だけの行を取得して保存する。サイトと同じプラグインなので、どの行がカードになるかの判定は 1 か所にある
export async function saveLinkCards(postsDir, cacheFile) {
  const plugin = createLinkCardPlugin({ cacheFile, save: true });
  for (const dir of await posts(postsDir))
    await markdownToHtml(await fs.readFile(path.join(dir, 'index.md'), 'utf8'), { mdastPlugins: [plugin] });
}

// image を指定した記事と、題名が空の下書きは飛ばす。作った画像のパスを返す
export async function saveOgImages(postsDir) {
  const made = [];
  for (const dir of await posts(postsDir)) {
    const source = await fs.readFile(path.join(dir, 'index.md'), 'utf8').catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
    if (source === undefined) continue;
    const { title, image } = parseFrontmatter(source).frontmatter;
    if (typeof title !== 'string' || !title.trim() || image) continue;
    if (await ensureOgImage(dir, title)) made.push(path.join(dir, 'og.png'));
  }
  return made;
}

const COMMANDS = {
  new: async (slug) => console.log(await createDraft(slug, 'drafts')),
  publish: async (slug) => {
    console.log(await publishDraft(slug, 'drafts', POSTS, new Date()));
    await saveLinkCards(POSTS, LINK_CARDS);
    for (const file of await saveOgImages(POSTS)) console.log(file);
  },
  'link-cards': () => saveLinkCards(POSTS, LINK_CARDS),
  og: async () => {
    for (const dir of [POSTS, 'drafts']) for (const file of await saveOgImages(dir)) console.log(file);
  },
};

if (import.meta.main) {
  const [command, slug] = process.argv.slice(2);
  try {
    await COMMANDS[command](slug);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
