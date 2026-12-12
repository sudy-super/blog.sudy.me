import fs from 'node:fs/promises';
import { defineMdastPlugin } from 'satteri';
import { bundledLanguages, codeToHtml } from 'shiki';

export type LinkMeta = { kind: 'card'; url: string; title: string; description?: string; image?: string; site: string };
export type TweetMeta = { kind: 'tweet'; url: string; text: string; lang?: string; author: string; handle: string; date: string };
export type AdventarMeta = { kind: 'adventar'; url: string; height: number };
// 取得した行をそのまま保存するので、相手のファイルが変わっても、書いたときの中身が残る
export type GithubFile = { kind: 'github'; url: string; repo: string; path: string; ref: string; from: number; to: number; code: string };
type Saved = LinkMeta | TweetMeta | AdventarMeta | GithubFile;

const ENDPOINTS = {
  x: 'https://publish.x.com/oembed',
  adventar: 'https://adventar.org/oembed',
  github: 'https://raw.githubusercontent.com',
};
type Endpoints = typeof ENDPOINTS;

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

// 属性の順序と引用符の種類によらず、<meta property|name="key" content="..."> の content を取り出す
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
  return { kind: 'card', url, title, ...(description && { description }), ...(image && { image }), site: new URL(url).hostname };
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

// 巨大な応答や終わらない応答を読み切らないよう、時間と大きさに上限を付ける
async function fetchText(url: string, accept: string): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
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
  // UTF-8 でないページ (Shift_JIS など) は、文字化けした題名を保存せずに失敗させる。
  // stream: true で、上限で切った位置の、文字の途中の半端なバイトを無視する
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks).subarray(0, MAX_BYTES), { stream: true });
}

const fetchJson = async (endpoint: string, query: Record<string, string>) =>
  JSON.parse(await fetchText(`${endpoint}?${new URLSearchParams(query)}`, 'application/json'));

// X と Twitter の投稿の URL を、x.com の形にそろえる (保存の鍵にする)
export function tweetUrl(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const { hostname, pathname } = new URL(url);
  if (!/^(www\.|mobile\.)?(x|twitter)\.com$/.test(hostname)) return null;
  const match = pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)(\/|$)/);
  return match && `https://x.com/${match[1]}/status/${match[2]}`;
}

// 応答の HTML はそのまま使わず、本文、名前、日付だけを取り出す
export function parseTweet(oembed: { url: string; author_name: string; author_url: string; html: string }): TweetMeta {
  const url = tweetUrl(oembed.url);
  const handle = oembed.author_url.match(/^https:\/\/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})$/)?.[1];
  const quote = oembed.html.match(/<blockquote[^>]*>\s*<p([^>]*)>([\s\S]*?)<\/p>[\s\S]*?<a [^>]*>([^<]*)<\/a>\s*<\/blockquote>/);
  if (!url || !handle || !quote) throw new Error('X の投稿として読めない応答です');
  const lang = quote[1].match(/\blang="([a-zA-Z-]+)"/)?.[1];
  return {
    kind: 'tweet',
    url,
    // 改行は残し、リンクなどのタグは中の文字だけにする
    text: decode(quote[2].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).trim(),
    ...(lang && { lang }),
    author: oembed.author_name,
    handle,
    date: decode(quote[3]).trim(),
  };
}

// X のスクリプト (src/scripts/tweets.ts) が、この引用を埋め込みに置き換える。スクリプトが動かなければ、引用のまま読める。
// data-dnt: 読者の閲覧を、X が広告などに使わないよう求める
export function renderTweet(tweet: TweetMeta): string {
  const lang = tweet.lang ? ` lang="${escape(tweet.lang)}"` : '';
  return (
    `<blockquote class="twitter-tweet" data-dnt="true"><p${lang} dir="ltr">${escape(tweet.text).replace(/\n/g, '<br>')}</p>` +
    `&mdash; ${escape(tweet.author)} (@${escape(tweet.handle)}) <a href="${escape(tweet.url)}">${escape(tweet.date)}</a></blockquote>`
  );
}

export function adventarUrl(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const { hostname, pathname } = new URL(url);
  const id = hostname === 'adventar.org' && pathname.match(/^\/calendars\/(\d+)(\/embed)?\/?$/)?.[1];
  return id ? `https://adventar.org/calendars/${id}` : null;
}

// 応答の HTML はそのまま使わず、高さだけを取り出す
export function parseAdventar(oembed: { url: string; height: unknown }, url: string): AdventarMeta {
  const { height } = oembed;
  if (adventarUrl(oembed.url) !== url || typeof height !== 'number' || !Number.isInteger(height) || height <= 0)
    throw new Error('Adventar のカレンダーとして読めない応答です');
  return { kind: 'adventar', url, height };
}

export const renderAdventar = ({ url, height }: AdventarMeta) =>
  `<iframe class="adventar-embed" src="${escape(url)}/embed" height="${height}" loading="lazy" title="アドベントカレンダー"></iframe>`;

// https://github.com/<持ち主>/<リポジトリ>/blob/<ブランチかコミット>/<パス>。末尾の #L3 か #L3-L7 で行を指定できる (Zenn と同じ書き方)
const GITHUB_FILE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/blob\/([^?#]+\/[^?#]+)(?:#L(\d+)(?:-L(\d+))?)?$/;
export const githubUrl = (url: string): string | null => (GITHUB_FILE.test(url) ? url : null);

// 行の指定がなければファイル全体。長いファイルを記事に丸ごと入れないよう、上限を設ける
const MAX_LINES = 200;

export function parseGithubFile(text: string, url: string): GithubFile {
  const [, owner, repo, rest, fromText, toText] = url.match(GITHUB_FILE)!;
  // ブランチ名に / を含むことがあり、ブランチとパスの区切りは決められない。見出しには、最初の / までをブランチとして出す
  const slash = rest.indexOf('/');
  const lines = text.replace(/\n$/, '').split('\n');
  const from = fromText ? Number(fromText) : 1;
  const to = toText ? Number(toText) : fromText ? from : lines.length;
  if (to < from || to > lines.length) throw new Error(`${from} 行目から ${to} 行目は、ファイル (${lines.length} 行) にありません`);
  if (to - from + 1 > MAX_LINES) throw new Error(`${to - from + 1} 行あります。#L1-L20 のように、出す行を ${MAX_LINES} 行までに絞ってください`);
  return {
    kind: 'github',
    url,
    repo: `${owner}/${repo}`,
    path: rest.slice(slash + 1),
    ref: rest.slice(0, slash),
    from,
    to,
    code: lines.slice(from - 1, to).join('\n'),
  };
}

// Octicons の mark-github
const GITHUB_MARK =
  'M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z';

export async function renderGithub(file: GithubFile): Promise<string> {
  const ext = file.path.match(/\.(\w+)$/)?.[1]?.toLowerCase();
  const code = await codeToHtml(file.code, {
    lang: ext && ext in bundledLanguages ? ext : 'text',
    // astro.config.mjs の shikiConfig と同じ
    themes: { light: 'github-light', dark: 'github-dark' },
    defaultColor: false,
  });
  const lines = file.from === file.to ? `Line ${file.from}` : `Lines ${file.from} to ${file.to}`;
  // コミットの値は、GitHub の表示と同じく先頭の 7 文字
  const ref = /^[0-9a-f]{40}$/.test(file.ref) ? file.ref.slice(0, 7) : file.ref;
  return (
    `<figure class="github-embed">` +
    `<figcaption class="github-embed__header">` +
    `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${GITHUB_MARK}"/></svg>` +
    `<span><a href="${escape(file.url)}" target="_blank" rel="noopener noreferrer">${escape(`${file.repo}/${file.path}`)}</a>` +
    `<span class="github-embed__lines">${escape(`${lines} in ${ref}`)}</span></span>` +
    `</figcaption>` +
    // 行番号は CSS の counter で付ける。Shiki の style の中に足す (style が 2 つあると、後ろが使われない)
    code.replace(/^(<pre [^>]*?style=")/, `$1counter-reset: line ${file.from - 1};--line-digits: ${String(file.to).length};`) +
    `</figure>`
  );
}

const render = (saved: Saved): string | Promise<string> => {
  switch (saved.kind) {
    case 'tweet':
      return renderTweet(saved);
    case 'adventar':
      return renderAdventar(saved);
    case 'github':
      return renderGithub(saved);
    case 'card':
      return renderCard(saved);
    default:
      throw new Error(`src/data/link-cards.json の ${(saved as Saved).url} の kind が不明です: ${(saved satisfies never as Saved).kind}`);
  }
};

// 上から順に当てはめる。key は保存の鍵にする形 (X の投稿は、x.com と twitter.com のどちらで書いても同じ鍵)
const KINDS: { key(url: string): string | null; fetch(url: string, e: Endpoints): Promise<Saved> }[] = [
  {
    key: tweetUrl,
    fetch: async (url, e) => parseTweet(await fetchJson(e.x, { url, omit_script: 'true', dnt: 'true', lang: 'ja' })),
  },
  {
    key: githubUrl,
    fetch: async (url, e) => {
      const [, owner, repo, rest] = url.match(GITHUB_FILE)!;
      return parseGithubFile(await fetchText(`${e.github}/${owner}/${repo}/${rest}`, 'text/plain'), url);
    },
  },
  { key: adventarUrl, fetch: async (url, e) => parseAdventar(await fetchJson(e.adventar, { url }), url) },
  {
    key: (url) => url,
    fetch: async (url) => {
      const meta = parseMeta(await fetchText(url, 'text/html'), url);
      if (!meta) throw new Error('題名を取得できません');
      return meta;
    },
  },
];

type Options = {
  // 取得結果を置くファイル。リポジトリに入れてコミットする
  cacheFile: string;
  // 公開した記事だけを読む `npm run link-cards` でだけ書く。開発サーバーは下書きも表示するので、
  // 書くと、下書きに書いた URL と題名がコミットするファイルに入る
  save: boolean;
  // テストで差し替える
  endpoints?: Partial<Endpoints>;
};

// 保存した URL は取得し直さないので、相手のページが消えてもカードは残る
export function createLinkCardPlugin({ cacheFile, save, endpoints }: Options) {
  const allEndpoints = { ...ENDPOINTS, ...endpoints };
  let cache: Promise<Record<string, Saved>> | undefined;
  // 同じ URL を複数の記事が同時に取得しないよう、取得中の約束を共有する
  const pending = new Map<string, Promise<Saved | null>>();
  // 書き込みを 1 つずつ順に行う (並んで書くと、互いの結果を上書きする)
  let writing = Promise.resolve();

  async function resolve(url: string, fetchSaved: (url: string, e: Endpoints) => Promise<Saved>): Promise<Saved | null> {
    const stored = await (cache ??= fs.readFile(cacheFile, 'utf8').then(JSON.parse));
    if (stored[url]) return stored[url];
    try {
      stored[url] = await fetchSaved(url, allEndpoints);
    } catch (e) {
      // ユーザーが認めた例外: 他人のサイトが落ちていてもビルドを止めず、ただのリンクとして出す。失敗は保存しないので、次にまた試す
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
  }

  return defineMdastPlugin({
    name: 'link-card',
    async paragraph(node, ctx) {
      // URL だけの行: 本文の直下の段落 (箇条書き、引用、脚注の中は対象外) で、子がリンク 1 つ、その文字が URL そのもの
      if (ctx.parent(node)?.type !== 'root' || node.children.length !== 1) return;
      const [link] = node.children;
      if (link.type !== 'link' || link.children.length !== 1) return;
      const [text] = link.children;
      if (text.type !== 'text' || text.value !== link.url || !httpUrl(link.url, link.url)) return;

      const kind = KINDS.find((k) => k.key(link.url) !== null)!;
      const url = kind.key(link.url)!;
      if (!pending.has(url)) pending.set(url, resolve(url, kind.fetch));
      const saved = await pending.get(url)!;
      if (saved) return { raw: await render(saved), mdxExpressions: false };
    },
  });
}
