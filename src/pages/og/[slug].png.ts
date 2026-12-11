import fs from 'node:fs/promises';
import path from 'node:path';
import type { APIContext } from 'astro';
import { ensureOgImage, ogFile, ogMismatch } from '../../lib/og';
import { getPosts, type Post } from '../../lib/posts';

export async function getStaticPaths() {
  // image を自分で指定した記事は、その画像を共有画像に使うので作らない
  return (await getPosts()).filter((post) => !post.image).map((post) => ({ params: { slug: post.slug }, props: { post } }));
}

// 共有画像は、記事のフォルダに保存したもの (og.png) を配る。
// 開発サーバーは、保存した画像がないか題名が古ければ、作り直して保存する (題名を変えて保存すれば、次に表示したとき新しくなる)。
// 公開用のビルドは作らない。古ければ止める (`npm run og` で作り直してコミットする)
export async function GET({ props }: APIContext<{ post: Post }>) {
  const dir = path.dirname(props.post.entry.filePath!);
  if (import.meta.env.DEV) await ensureOgImage(dir, props.post.title);
  else {
    const mismatch = await ogMismatch(dir, props.post.title);
    if (mismatch) throw new Error(`${mismatch}。\`npm run og\` で作り直して、コミットしてください`);
  }
  return new Response(new Uint8Array(await fs.readFile(ogFile(dir))), { headers: { 'Content-Type': 'image/png' } });
}
