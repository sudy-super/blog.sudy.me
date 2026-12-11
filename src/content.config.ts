import { defineCollection, type SchemaContext } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { isDateOnly } from './lib/date';

const loader = (base: string, pattern: string | string[] = '*/index.md') =>
  glob({ base, pattern, generateId: ({ entry }) => entry.split('/')[0] });

const date = z.date().refine(isDateOnly, '日付は 2026-12-11 の形で書いてください (時刻や時差は付けない)');

const optional = ({ image }: SchemaContext) => ({
  updated: date.optional(),
  image: image().optional(),
});

const posts = defineCollection({
  loader: loader('./src/content/posts'),
  schema: (ctx) => z.strictObject({ title: z.string().trim().min(1), date, ...optional(ctx) }),
});

// 公開用のビルド (`astro build`) では、下書きを読まない (どのファイルにも合わない指定にする)。
// 読むと、Astro は読み込むと同時に記事を描画するので、下書きの画像が dist に出力され、
// 下書きの数式の誤りがビルドを止める。
// 開発サーバー以外のすべて (`import.meta.env.DEV` が偽) で外すと、型の検査 (`astro check`) も下書きを読まなくなる。
// 型の検査は開発サーバーと同じ作業用のフォルダ (.astro) を使うので、動いている開発サーバーで下書きの画像が出なくなる
const isBuild = process.argv[2] === 'build';

const drafts = defineCollection({
  loader: loader('./drafts', isBuild ? [] : '*/index.md'),
  schema: (ctx) => z.strictObject({ title: z.string(), date: date.optional(), ...optional(ctx) }),
});

export const collections = { posts, drafts };
