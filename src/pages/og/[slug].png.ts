import type { APIContext } from 'astro';
import { renderOgImage } from '../../lib/og';
import { getPosts, type Post } from '../../lib/posts';

export async function getStaticPaths() {
  // image を自分で指定した記事は、その画像を共有画像に使うので作らない
  return (await getPosts()).filter((post) => !post.image).map((post) => ({ params: { slug: post.slug }, props: { post } }));
}

export async function GET({ props }: APIContext<{ post: Post }>) {
  return new Response(new Uint8Array(await renderOgImage(props.post.title)), { headers: { 'Content-Type': 'image/png' } });
}
