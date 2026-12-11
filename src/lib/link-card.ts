import fs from 'node:fs/promises';
import { defineMdastPlugin } from 'satteri';

export type LinkMeta = { url: string; title: string; description?: string; image?: string; site: string };
// X の投稿。X のスクリプトが、引用を埋め込み (いいねの数や画像の付いた表示) に置き換える
export type TweetMeta = {
  kind: 'tweet';
  url: string;
  text: string;
  lang?: string;
  author: string;
  handle: string;
  date: string;
};
type Saved = LinkMeta | TweetMeta;

// X の公式の窓口。投稿の URL を渡すと、埋め込み用の HTML を返す
const OEMBED_ENDPOINT = 'https://publish.x.com/oembed';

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

// 巨大な応答や終わらない応答を読み切らないよう、時間と大きさに上限を付けて取得する
async function fetchText(url: string, accept: string): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; link-card)', accept },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const type = response.headers.get('content-type') ?? '';
  if (!type.includes(accept)) throw new Error(`${accept} ではありません (${type || 'content-type なし'})`);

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
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
}

async function fetchMeta(url: string): Promise<LinkMeta> {
  const meta = parseMeta(await fetchText(url, 'text/html'), url);
  if (!meta) throw new Error('題名を取得できません');
  return meta;
}

// X と Twitter の投稿の URL なら、x.com の形にそろえて返す (保存の鍵にする)。それ以外は null
export function tweetUrl(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const { hostname, pathname } = new URL(url);
  if (!/^(www\.|mobile\.)?(x|twitter)\.com$/.test(hostname)) return null;
  const match = pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)(\/|$)/);
  return match && `https://x.com/${match[1]}/status/${match[2]}`;
}

// 公式の窓口の応答から、本文、名前、日付だけを取り出す。応答の HTML はそのまま使わない
export function parseTweet(oembed: { url: string; author_name: string; author_url: string; html: string }): TweetMeta {
  const url = tweetUrl(oembed.url);
  const handle = oembed.author_url.match(/^https:\/\/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})$/)?.[1];
  const quote = oembed.html.match(/<blockquote[^>]*>\s*<p([^>]*)>([\s\S]*?)<\/p>[\s\S]*?<a [^>]*>([^<]*)<\/a>\s*<\/blockquote>/);
  if (!url || !handle || !quote) throw new Error('X の投稿として読めない応答です');
  const lang = quote[1].match(/\blang="([a-zA-Z-]+)"/)?.[1];
  return {
    kind: 'tweet',
    url,
    // 改行は残し、ほかのタグ (リンクなど) は中の文字だけにする
    text: decode(quote[2].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).trim(),
    ...(lang && { lang }),
    author: oembed.author_name,
    handle,
    date: decode(quote[3]).trim(),
  };
}

// X のスクリプト (widgets.js) が、この引用を埋め込みに置き換える。スクリプトが動かない環境では、引用のまま読める。
// data-dnt: 読者の閲覧を、X が広告などに使わないよう求める
export function renderTweet(tweet: TweetMeta): string {
  const lang = tweet.lang ? ` lang="${escape(tweet.lang)}"` : '';
  return (
    `<blockquote class="twitter-tweet" data-dnt="true"><p${lang} dir="ltr">${escape(tweet.text).replace(/\n/g, '<br>')}</p>` +
    `&mdash; ${escape(tweet.author)} (@${escape(tweet.handle)}) <a href="${escape(tweet.url)}">${escape(tweet.date)}</a></blockquote>`
  );
}

async function fetchTweet(url: string, endpoint: string): Promise<TweetMeta> {
  const query = new URLSearchParams({ url, omit_script: 'true', dnt: 'true', lang: 'ja' });
  return parseTweet(JSON.parse(await fetchText(`${endpoint}?${query}`, 'application/json')));
}

type Options = {
  // 取得結果を置くファイル。リポジトリに入れてコミットする
  cacheFile: string;
  // 新しく取得した分をファイルに書くか。公開用のビルドでだけ書く。
  // 開発サーバーは下書きも表示するので、書くと、下書きに書いた URL と題名がコミットするファイルに入る
  save: boolean;
  // X の公式の窓口の場所。テストで差し替える
  oembedEndpoint?: string;
};

// 保存した URL は取得し直さないので、相手のページが消えてもカードは残る
export function createLinkCardPlugin({ cacheFile, save, oembedEndpoint = OEMBED_ENDPOINT }: Options) {
  let cache: Promise<Record<string, Saved>> | undefined;
  const loadCache = () => (cache ??= fs.readFile(cacheFile, 'utf8').then(JSON.parse));
  // 同じ URL を複数の記事が同時に取得しないよう、取得中の約束を共有する
  const pending = new Map<string, Promise<Saved | null>>();
  // ファイルへの書き込みを 1 つずつ順に行う (並んで書くと、互いの結果を上書きする)
  let writing: Promise<void> = Promise.resolve();

  // tweet: X の投稿として取得するか (url は、x.com の形にそろえたもの)
  function resolveMeta(url: string, tweet: boolean): Promise<Saved | null> {
    if (!pending.has(url))
      pending.set(
        url,
        loadCache().then(async (stored) => {
          if (stored[url]) return stored[url];
          try {
            stored[url] = tweet ? await fetchTweet(url, oembedEndpoint) : await fetchMeta(url);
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

      // X の投稿は、x.com と twitter.com のどちらで書いても、同じ鍵で保存する
      const tweet = tweetUrl(link.url);
      const meta = await resolveMeta(tweet ?? link.url, tweet !== null);
      if (meta) return { raw: 'kind' in meta ? renderTweet(meta) : renderCard(meta), mdxExpressions: false };
    },
  });
}
