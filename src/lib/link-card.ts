import fs from 'node:fs/promises';
import { defineMdastPlugin } from 'satteri';

export type LinkMeta = { url: string; title: string; description?: string; image?: string; site: string };

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 1_000_000;

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== '#') return NAMED[ref.toLowerCase()] ?? whole;
    const code = ref[1].toLowerCase() === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const clean = (s: string | undefined) => (s === undefined ? undefined : decode(s).replace(/\s+/g, ' ').trim() || undefined);

// <meta property="og:title" content="..."> の content を、属性の順序と引用符の種類によらず取り出す
function metaContent(html: string, key: string): string | undefined {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attr = (name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
    const id = attr('property') ?? attr('name');
    if ((id?.[1] ?? id?.[2])?.toLowerCase() !== key) continue;
    const content = attr('content');
    if (content) return content[1] ?? content[2];
  }
}

function httpUrl(value: string | undefined, base: string): string | undefined {
  if (!value || !URL.canParse(value, base)) return undefined;
  const url = new URL(value, base);
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
}

export function parseMeta(html: string, url: string): LinkMeta | null {
  const title = clean(metaContent(html, 'og:title')) ?? clean(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  if (!title) return null;
  const description = clean(metaContent(html, 'og:description') ?? metaContent(html, 'description'));
  const image = httpUrl(clean(metaContent(html, 'og:image')), url);
  return {
    url,
    title,
    ...(description && { description }),
    ...(image && { image }),
    site: new URL(url).hostname,
  };
}

export function renderCard(meta: LinkMeta): string {
  const text = [
    `<span class="link-card__title">${escape(meta.title)}</span>`,
    meta.description && `<span class="link-card__description">${escape(meta.description)}</span>`,
    `<span class="link-card__site">${escape(meta.site)}</span>`,
  ];
  // 相手の画像はその URL から直接表示する。参照元は送らない
  const image =
    meta.image &&
    `<img class="link-card__image" src="${escape(meta.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  return (
    `<a class="link-card" href="${escape(meta.url)}" target="_blank" rel="noopener noreferrer">` +
    `<span class="link-card__text">${text.filter(Boolean).join('')}</span>${image ?? ''}</a>`
  );
}

async function fetchMeta(url: string): Promise<LinkMeta> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; link-card)', accept: 'text/html' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const type = response.headers.get('content-type') ?? '';
  if (!type.includes('text/html')) throw new Error(`HTML ではありません (${type || 'content-type なし'})`);

  // 巨大なページや終わらない応答を読み切らない
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body!) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= MAX_BYTES) break;
  }
  // UTF-8 として読めないページ (Shift_JIS など) は、文字化けした題名を保存せずに失敗させる。
  // 上限で切った位置が文字の途中でも失敗しないよう、stream: true で末尾の半端なバイトを無視する
  const bytes = Buffer.concat(chunks).subarray(0, MAX_BYTES);
  const meta = parseMeta(new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true }), url);
  if (!meta) throw new Error('題名を取得できません');
  return meta;
}

type Options = {
  // 取得結果を置くファイル。リポジトリに入れてコミットする
  cacheFile: string;
  // 新しく取得した分をファイルに書くか。公開用のビルドでだけ書く。
  // 開発サーバーは下書きも表示するので、書くと、下書きに書いた URL と題名がコミットするファイルに入る
  save: boolean;
};

// 保存した URL は取得し直さないので、相手のページが消えてもカードは残る
export function createLinkCardPlugin({ cacheFile, save }: Options) {
  let cache: Promise<Record<string, LinkMeta>> | undefined;
  const loadCache = () => (cache ??= fs.readFile(cacheFile, 'utf8').then(JSON.parse));
  // 同じ URL を複数の記事が同時に取得しないよう、取得中の約束を共有する
  const pending = new Map<string, Promise<LinkMeta | null>>();
  // ファイルへの書き込みを 1 つずつ順に行う (並んで書くと、互いの結果を上書きする)
  let writing: Promise<void> = Promise.resolve();

  function resolveMeta(url: string): Promise<LinkMeta | null> {
    if (!pending.has(url))
      pending.set(
        url,
        loadCache().then(async (stored) => {
          if (stored[url]) return stored[url];
          try {
            stored[url] = await fetchMeta(url);
          } catch (e) {
            // ユーザーが認めた例外: 他人のサイトが落ちていてもビルドを止めず、ただのリンクとして出す。
            // 失敗は保存しないので、次のビルドでまた試す
            console.warn(`[link-card] ${url} を取得できません: ${e instanceof Error ? e.message : e}`);
            return null;
          }
          if (save) {
            writing = writing.then(() => {
              const sorted = Object.fromEntries(Object.entries(stored).sort(([a], [b]) => a.localeCompare(b)));
              return fs.writeFile(cacheFile, `${JSON.stringify(sorted, null, 2)}\n`);
            });
            await writing;
          }
          return stored[url];
        }),
      );
    return pending.get(url)!;
  }

  return defineMdastPlugin({
    name: 'link-card',
    async paragraph(node, ctx) {
      // URL だけの行: 本文の直下の段落で (箇条書き、引用、脚注の中は対象外)、子がリンク 1 つ、その文字が URL そのもの
      if (ctx.parent(node)?.type !== 'root' || node.children.length !== 1) return;
      const [link] = node.children;
      if (link.type !== 'link' || link.children.length !== 1) return;
      const [text] = link.children;
      if (text.type !== 'text' || text.value !== link.url || !httpUrl(link.url, link.url)) return;

      const meta = await resolveMeta(link.url);
      if (meta) return { raw: renderCard(meta), mdxExpressions: false };
    },
  });
}
