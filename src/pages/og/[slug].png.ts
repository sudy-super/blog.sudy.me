import fs from 'node:fs/promises';
import path from 'node:path';
import type { APIContext } from 'astro';
import { ensureOgImage, ogFile, ogMismatch } from '../../lib/og';
import { getPosts, type Post } from '../../lib/posts';

// image を指定した記事は、その画像を使う
export const getStaticPaths = async () =>
  (await getPosts()).filter((post) => !post.image).map((post) => ({ params: { slug: post.slug }, props: { post } }));

// 開発サーバーは古い画像を作り直す。公開用のビルドは作らず、古ければ止める
export async function GET({ props }: APIContext<{ post: Post }>) {
  const dir = path.dirname(props.post.entry.filePath!);
  if (import.meta.env.DEV) await ensureOgImage(dir, props.post.title);
  else {
    const mismatch = await ogMismatch(dir, props.post.title);
    if (mismatch) throw new Error(`${mismatch}。\`npm run og\` で作り直して、コミットしてください`);
  }
  return new Response(new Uint8Array(await fs.readFile(ogFile(dir))), { headers: { 'Content-Type': 'image/png' } });
}
