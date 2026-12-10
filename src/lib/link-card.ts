import fs from 'node:fs/promises';
import { defineMdastPlugin } from 'satteri';

export type LinkMeta = { url: string; title: string; description?: string; image?: string; site: string };

const CACHE_FILE = 'src/data/link-cards.json';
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
  const meta = parseMeta(Buffer.concat(chunks).subarray(0, MAX_BYTES).toString('utf8'), url);
  if (!meta) throw new Error('題名を取得できません');
  return meta;
}

// 取得結果はリポジトリ内のファイルに残す。保存済みの URL は再取得しないので、相手のページが消えてもカードは残る
let cache: Promise<Record<string, LinkMeta>> | undefined;
const loadCache = () => (cache ??= fs.readFile(CACHE_FILE, 'utf8').then(JSON.parse));
const pending = new Map<string, Promise<LinkMeta | null>>();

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
        const sorted = Object.fromEntries(Object.entries(stored).sort(([a], [b]) => a.localeCompare(b)));
        await fs.writeFile(CACHE_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
        return stored[url];
      }),
    );
  return pending.get(url)!;
}

export const linkCardPlugin = defineMdastPlugin({
  name: 'link-card',
  async paragraph(node) {
    // URL だけの行: 段落の子がリンク 1 つで、その文字が URL そのもの
    if (node.children.length !== 1) return;
    const [link] = node.children;
    if (link.type !== 'link' || link.children.length !== 1) return;
    const [text] = link.children;
    if (text.type !== 'text' || text.value !== link.url || !httpUrl(link.url, link.url)) return;

    const meta = await resolveMeta(link.url);
    if (meta) return { raw: renderCard(meta), mdxExpressions: false };
  },
});
