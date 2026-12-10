import { defineCollection, type SchemaContext } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const loader = (base: string) =>
  glob({ base, pattern: '*/index.md', generateId: ({ entry }) => entry.split('/')[0] });

const optional = ({ image }: SchemaContext) => ({
  updated: z.date().optional(),
  image: image().optional(),
});

const posts = defineCollection({
  loader: loader('./src/content/posts'),
  schema: (ctx) => z.strictObject({ title: z.string().min(1), date: z.date(), ...optional(ctx) }),
});

const drafts = defineCollection({
  loader: loader('./drafts'),
  schema: (ctx) => z.strictObject({ title: z.string(), date: z.date().optional(), ...optional(ctx) }),
});

export const collections = { posts, drafts };
