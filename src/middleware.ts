import { defineMiddleware } from 'astro:middleware';

// Astro は開発サーバーでも画像を 1 年間ブラウザに保存させる。URL はファイル名と大きさで決まるので、
// 同じ名前と大きさで差し替えると、古い画像が出続ける。開発サーバーでは保存させない
export const onRequest = defineMiddleware(async ({ url }, next) => {
  const response = await next();
  if (import.meta.env.DEV && url.pathname === '/_image/') response.headers.set('Cache-Control', 'no-store');
  return response;
});
