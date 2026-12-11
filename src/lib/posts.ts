import fs from 'node:fs/promises';
import { getCollection, type CollectionEntry } from 'astro:content';
import { slugError } from './slug';

type Entry = CollectionEntry<'posts'> | CollectionEntry<'drafts'>;

export type Post = {
  slug: string;
  draft: boolean;
  title: string;
  date?: Date;
  updated?: Date;
  image?: ImageMetadata;
  entry: Entry;
};

const toPost = (entry: Entry, draft: boolean): Post => ({ slug: entry.id, draft, ...entry.data, entry });

// 記事のフォルダ名は、collection ではなくフォルダの一覧から調べる。
// 公開用のビルドは下書きを読まないが、名前の誤りと重複は公開する前に知らせたい
const folders = async (dir: string) =>
  (await fs.readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);

async function checkSlugs() {
  const seen = new Set<string>();
  for (const slug of [...(await folders('src/content/posts')), ...(await folders('drafts'))]) {
    const error = slugError(slug);
    if (error) throw new Error(`記事のフォルダ名が不正です: ${error}`);
    if (seen.has(slug)) throw new Error(`"${slug}" が drafts/ と src/content/posts/ の両方にあります`);
    seen.add(slug);
  }
}

export async function getPosts(): Promise<Post[]> {
  await checkSlugs();
  const published = (await getCollection('posts')).map((e) => toPost(e, false));
  // 公開用のビルド (astro build) では、drafts は空 (src/content.config.ts)
  const drafts = (await getCollection('drafts')).map((e) => toPost(e, true));

  return [...published, ...drafts].sort(
    (a, b) =>
      // 日付のない下書きを先頭に、あとは新しい順
      (b.date?.getTime() ?? Infinity) - (a.date?.getTime() ?? Infinity) || a.slug.localeCompare(b.slug),
  );
}

// 項目の `2026-12-11` は UTC の 0 時として読まれるので、UTC のまま取り出せば書いた日付になる。
// isoDate は `<time datetime>` 用 (ハイフンの形が決まり)、displayDate は画面に出す形 (2026/12/11)
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const displayDate = (d: Date) => isoDate(d).replaceAll('-', '/');

export const ogPath = (slug: string) => `/og/${slug}.png`;
