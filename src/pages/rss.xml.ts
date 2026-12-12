import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getPosts } from '../lib/posts';

export async function GET(context: APIContext) {
  const posts = await getPosts();
  return rss({
    title: 'sudume',
    description: 'sudy のブログ',
    site: context.site!,
    items: posts.map((post) => ({ title: post.title, pubDate: post.date, link: `/${post.slug}/` })),
  });
}
