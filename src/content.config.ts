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

// 下書きは開発サーバーでだけ読む (それ以外では、どのファイルにも合わない指定にする)。
// 公開用のビルドで読むと、下書きの画像が dist に出力され、
// 下書きに書いた URL と題名がリンクカードの取得結果 (コミットするファイル) に入る
const drafts = defineCollection({
  loader: loader('./drafts', import.meta.env.DEV ? '*/index.md' : []),
  schema: (ctx) => z.strictObject({ title: z.string(), date: date.optional(), ...optional(ctx) }),
});

export const collections = { posts, drafts };
