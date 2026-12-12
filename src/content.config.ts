import { defineCollection, type SchemaContext } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { isDateOnly } from './lib/date';

const loader = (base: string, pattern: string | string[]) =>
  glob({ base, pattern, generateId: ({ entry }) => entry.split('/')[0] });

const date = z.date().refine(isDateOnly, '日付は 2026-12-11 の形で書いてください (時刻や時差は付けない)');

const optional = ({ image }: SchemaContext) => ({
  updated: date.optional(),
  image: image().optional(),
});

const posts = defineCollection({
  loader: loader('./src/content/posts', '*/index.md'),
  schema: (ctx) => z.strictObject({ title: z.string().trim().min(1), date, ...optional(ctx) }),
});

// 公開用のビルドでは下書きを読まない (読むと同時に描画され、下書きの画像が dist に出て、数式の誤りがビルドを止める)。
// import.meta.env.DEV で分けると astro check も読まなくなり、作業用のフォルダ (.astro) を共有する開発サーバーで画像が出なくなる
const isBuild = process.argv[2] === 'build';

const drafts = defineCollection({
  loader: loader('./drafts', isBuild ? [] : '*/index.md'),
  schema: (ctx) => z.strictObject({ title: z.string(), date: date.optional(), ...optional(ctx) }),
});

export const collections = { posts, drafts };
