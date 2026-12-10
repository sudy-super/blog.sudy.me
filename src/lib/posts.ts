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

export async function getPosts(): Promise<Post[]> {
  const published = (await getCollection('posts')).map((e) => toPost(e, false));
  const drafts = (await getCollection('drafts')).map((e) => toPost(e, true));

  // 下書きは公開用のビルドに出さないが、名前の誤りは公開する前に知らせる
  const seen = new Set<string>();
  for (const { slug } of [...published, ...drafts]) {
    const error = slugError(slug);
    if (error) throw new Error(`記事のフォルダ名が不正です: ${error}`);
    if (seen.has(slug)) throw new Error(`"${slug}" が drafts/ と src/content/posts/ の両方にあります`);
    seen.add(slug);
  }

  return [...published, ...(import.meta.env.DEV ? drafts : [])].sort(
    (a, b) =>
      // 日付のない下書きを先頭に、あとは新しい順
      (b.date?.getTime() ?? Infinity) - (a.date?.getTime() ?? Infinity) || a.slug.localeCompare(b.slug),
  );
}

// 項目の `2026-12-11` は UTC の 0 時として読まれるので、UTC のまま取り出せば書いた日付になる
export const formatDate = (d: Date) => d.toISOString().slice(0, 10);

export const ogPath = (slug: string) => `/og/${slug}.png`;
