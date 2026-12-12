import fs from 'node:fs/promises';
import { getCollection, type CollectionEntry } from 'astro:content';
import { localDate } from './date';
import { slugError } from './slug';

export type Post = {
  slug: string;
  title: string;
  date: Date;
  updated?: Date;
  image?: ImageMetadata;
  entry: CollectionEntry<'posts'> | CollectionEntry<'drafts'>;
};

// 名前の誤りと重複は、公開用のビルド (下書きを読まない) でも知らせたいので、collection ではなくフォルダを見る
async function checkSlugs() {
  const seen = new Set<string>();
  for (const dir of ['src/content/posts', 'drafts'])
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const error = slugError(e.name);
      if (error) throw new Error(`記事のフォルダ名が不正です: ${error}`);
      if (seen.has(e.name)) throw new Error(`"${e.name}" が drafts/ と src/content/posts/ の両方にあります`);
      seen.add(e.name);
    }
}

// 新しい順。日付のない下書きには、公開したときに入る今日の日付を出す
export async function getPosts(): Promise<Post[]> {
  await checkSlugs();
  const today = new Date(`${localDate(new Date())}T00:00:00Z`);
  const entries = [...(await getCollection('posts')), ...(await getCollection('drafts'))];
  return entries
    .map((entry) => ({ slug: entry.id, ...entry.data, date: entry.data.date ?? today, entry }))
    .sort((a, b) => b.date.getTime() - a.date.getTime() || a.slug.localeCompare(b.slug));
}

export const staticPaths = async () => (await getPosts()).map((post) => ({ params: { slug: post.slug }, props: { post } }));
