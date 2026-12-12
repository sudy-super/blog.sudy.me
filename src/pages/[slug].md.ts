import fs from 'node:fs/promises';
import type { APIContext } from 'astro';
import { getPosts, type Post } from '../lib/posts';

// 記事の URL の末尾 (/) を .md に替えると、原稿の Markdown が返る (itsu.dev と同じ)。
// 原稿は、書いたままの中身 (先頭の記事の項目も含む) を返す。画像の相対パスも、そのまま
export async function getStaticPaths() {
  return (await getPosts()).map((post) => ({ params: { slug: post.slug }, props: { post } }));
}

export async function GET({ props }: APIContext<{ post: Post }>) {
  return new Response(await fs.readFile(props.post.entry.filePath!, 'utf8'), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
}
