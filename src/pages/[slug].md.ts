import fs from 'node:fs/promises';
import type { APIContext } from 'astro';
import { staticPaths, type Post } from '../lib/posts';

// 記事の URL の末尾の / を .md に替えると、書いたままの原稿が返る
export const getStaticPaths = staticPaths;

export const GET = async ({ props }: APIContext<{ post: Post }>) =>
  new Response(await fs.readFile(props.post.entry.filePath!, 'utf8'), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
