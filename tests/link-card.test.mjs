import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import {
  adventarUrl,
  createLinkCardPlugin,
  githubUrl,
  parseAdventar,
  parseGithubFile,
  parseMeta,
  parseTweet,
  renderAdventar,
  renderCard,
  renderGithub,
  renderTweet,
  tweetUrl,
} from '../src/lib/link-card.ts';

// 一時的なサーバーで、Markdown を描く。source の {base} はサーバーの URL に替わる。
// 返すのは HTML、保存した中身、サーバーが受けた要求のパス
async function render(source, { type, body, endpoint = () => ({}), save = true }) {
  const cacheFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'link-card-')), 'cache.json');
  fs.writeFileSync(cacheFile, '{}\n');
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.url);
    res.writeHead(200, { 'content-type': type }).end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const plugin = createLinkCardPlugin({ cacheFile, save, endpoints: endpoint(base) });
    const { html } = await markdownToHtml(source.replaceAll('{base}', base), { mdastPlugins: [plugin] });
    return { html, saved: JSON.parse(fs.readFileSync(cacheFile, 'utf8')), seen, base, cacheFile };
  } finally {
    server.close();
  }
}

const json = (body) => ({ type: 'application/json; charset=utf-8', body: JSON.stringify(body) });

// --- ふつうのページ

test('parseMeta は og の値を読み、文字参照を戻し、画像の URL を絶対にする', () => {
  const html =
    '<title>T</title><meta property="og:title" content="A &amp; B">' +
    '<meta property="og:description" content="D"><meta property="og:image" content="/i.png">';
  assert.deepEqual(parseMeta(html, 'https://ex.com/p'), {
    kind: 'card',
    url: 'https://ex.com/p',
    title: 'A & B',
    description: 'D',
    image: 'https://ex.com/i.png',
    site: 'ex.com',
  });
});

test('parseMeta は、属性の順序と引用符が違っても読む', () => {
  const meta = parseMeta("<meta content='題名' property='og:title'><meta name=\"description\" content=\"説明\">", 'https://ex.com/');
  assert.equal(meta.title, '題名');
  assert.equal(meta.description, '説明');
});

test('parseMeta は、og がなければ <title> を使い、題名が取れなければ null を返す', () => {
  assert.deepEqual(parseMeta('<title>\n  T &#x3042;&#12356;\n</title>', 'https://www.ex.com/a'), {
    kind: 'card',
    url: 'https://www.ex.com/a',
    title: 'T あい',
    site: 'www.ex.com',
  });
  assert.equal(parseMeta('<p>no title</p>', 'https://ex.com/'), null);
  assert.equal(parseMeta('<title>   </title>', 'https://ex.com/'), null);
});

test('parseMeta は、http と https 以外の画像の URL を捨てる', () => {
  for (const src of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'file:///etc/passwd'])
    assert.equal(parseMeta(`<title>T</title><meta property="og:image" content="${src}">`, 'https://ex.com/').image, undefined, src);
});

test('renderCard は、取得した文字列を HTML として解釈させず、画像がなければ img を出さない', () => {
  const html = renderCard({
    kind: 'card',
    url: 'https://ex.com/?a=1&b="2"',
    title: '<script>alert(1)</script>',
    description: '"><img src=x onerror=alert(1)>',
    image: 'https://ex.com/i.png?"onload="alert(1)',
    site: 'ex.com',
  });
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('"onload="'));
  assert.ok(html.includes('href="https://ex.com/?a=1&amp;b=&quot;2&quot;"'));
  assert.ok(!renderCard({ kind: 'card', url: 'https://ex.com/', title: 'T', site: 'ex.com' }).includes('<img'));
});

const PAGE = { type: 'text/html; charset=utf-8', body: '<title>相手</title>' };

test('カードになるのは本文の直下の URL だけの行 (箇条書き、引用、脚注の中は対象外)', async () => {
  const { html, saved, base } = await render('{base}/\n\n- {base}/\n\n> {base}/\n\n注[^1]\n\n[^1]: {base}/\n', PAGE);
  assert.equal(html.match(/class="link-card"/g)?.length, 1);
  assert.deepEqual(saved, { [`${base}/`]: { kind: 'card', url: `${base}/`, title: '相手', site: '127.0.0.1' } });
});

test('保存データに kind がないと、その URL を示して止まる', async () => {
  const cacheFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'link-card-')), 'cache.json');
  fs.writeFileSync(cacheFile, JSON.stringify({ 'https://ex.com/': { url: 'https://ex.com/', title: 'T', site: 'ex.com' } }));
  const plugin = createLinkCardPlugin({ cacheFile, save: false });
  await assert.rejects(async () => markdownToHtml('https://ex.com/\n', { mdastPlugins: [plugin] }), /https:\/\/ex\.com\/ の kind が不明/);
});

// 開発サーバーは下書きも表示するので、書くと、下書きの URL と題名がコミットするファイルに入る
test('save: false なら、カードは出すが、取得結果をファイルに書かない', async () => {
  const { html, saved } = await render('{base}/\n', { ...PAGE, save: false });
  assert.match(html, /class="link-card"/);
  assert.deepEqual(saved, {});
});

// --- X の投稿

const TWEET = {
  url: 'https://x.com/sudy_super/status/1846081119466508671',
  author_name: 'sudy',
  author_url: 'https://x.com/sudy_super',
  html:
    '<blockquote class="twitter-tweet" data-lang="ja" data-dnt="true"><p lang="ja" dir="ltr">WORDとAC部屋に<br>連行されてる <a href="https://t.co/abc">pic.x.com/abc</a></p>' +
    '&mdash; sudy (@sudy_super) <a href="https://x.com/sudy_super/status/1846081119466508671?ref_src=twsrc%5Etfw">2024年10月15日</a></blockquote>\n',
};

test('tweetUrl は、X と Twitter の投稿の URL だけを見分け、x.com の形にそろえる', () => {
  const id = '1846081119466508671';
  for (const url of [
    `https://twitter.com/sudy_super/status/${id}`,
    `https://x.com/sudy_super/status/${id}`,
    `https://mobile.twitter.com/sudy_super/status/${id}?s=20`,
    `https://www.x.com/sudy_super/status/${id}/photo/1`,
  ])
    assert.equal(tweetUrl(url), `https://x.com/sudy_super/status/${id}`, url);
  for (const url of ['https://x.com/sudy_super', 'https://x.com/home', 'https://example.com/sudy_super/status/1', 'https://x.com.example.com/a/status/1', 'https://x.com/a/status/abc'])
    assert.equal(tweetUrl(url), null, url);
});

test('parseTweet は本文、名前、日付だけを取り出し、X のものでない応答を受け付けない', () => {
  assert.deepEqual(parseTweet(TWEET), {
    kind: 'tweet',
    url: 'https://x.com/sudy_super/status/1846081119466508671',
    text: 'WORDとAC部屋に\n連行されてる pic.x.com/abc',
    lang: 'ja',
    author: 'sudy',
    handle: 'sudy_super',
    date: '2024年10月15日',
  });
  assert.throws(() => parseTweet({ ...TWEET, url: 'https://evil.example/a/status/1' }));
  assert.throws(() => parseTweet({ ...TWEET, html: '<p>引用がない</p>' }));
});

test('renderTweet は、取得した文字列を HTML として解釈させない', () => {
  const html = renderTweet({
    kind: 'tweet',
    url: 'https://x.com/sudy_super/status/1',
    text: '<script>alert(1)</script>\n2 行目 "引用符"',
    lang: 'ja',
    author: '<b>名前</b>',
    handle: 'sudy_super',
    date: '2024年10月15日',
  });
  assert.ok(html.startsWith('<blockquote class="twitter-tweet" data-dnt="true"'));
  assert.ok(!html.includes('<b>名前</b>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;<br>2 行目 &quot;引用符&quot;'));
});

test('X の投稿の URL だけの行は、x.com の形にそろえた鍵で取得・保存し、2 回目は取得しない', async () => {
  const { html, saved, seen, cacheFile } = await render('https://twitter.com/sudy_super/status/1846081119466508671\n', {
    ...json(TWEET),
    endpoint: (base) => ({ x: base }),
  });
  assert.match(html, /<blockquote class="twitter-tweet"/);
  assert.equal(new URL(seen[0], 'http://x').searchParams.get('url'), TWEET.url);
  assert.deepEqual(Object.keys(saved), [TWEET.url]);

  const again = createLinkCardPlugin({ cacheFile, save: true, endpoints: { x: 'http://127.0.0.1:1/' } });
  assert.match((await markdownToHtml(`${TWEET.url}\n`, { mdastPlugins: [again] })).html, /<blockquote class="twitter-tweet"/);
});

// --- GitHub のファイル

const FILE = 'line 1\nline 2 <b>&</b>\nline 3\nline 4\nline 5\n';

test('githubUrl は、GitHub のファイルの URL だけを見分ける', () => {
  for (const url of [
    'https://github.com/octocat/Spoon-Knife/blob/main/README.md',
    'https://github.com/octocat/Spoon-Knife/blob/main/README.md#L1-L3',
    'https://github.com/octocat/Spoon-Knife/blob/main/src/a.ts#L7',
  ])
    assert.equal(githubUrl(url), url);
  for (const url of [
    'https://github.com/octocat/Spoon-Knife',
    'https://github.com/octocat/Spoon-Knife/tree/main/src',
    'https://github.com/octocat/Spoon-Knife/blob/main',
    'https://github.com/octocat/Spoon-Knife/blob/main/README.md?plain=1',
    'https://github.com/octocat/Spoon-Knife/blob/main/README.md#readme',
    'https://github.com.example.com/a/b/blob/main/x',
  ])
    assert.equal(githubUrl(url), null, url);
});

test('parseGithubFile は、指定した行 (1 行、範囲、なしはファイル全体) を取り出す', () => {
  const url = 'https://github.com/octocat/Spoon-Knife/blob/main/src/a.ts#L2-L4';
  assert.deepEqual(parseGithubFile(FILE, url), {
    kind: 'github',
    url,
    repo: 'octocat/Spoon-Knife',
    path: 'src/a.ts',
    ref: 'main',
    from: 2,
    to: 4,
    code: 'line 2 <b>&</b>\nline 3\nline 4',
  });
  assert.equal(parseGithubFile(FILE, 'https://github.com/a/b/blob/main/x.txt#L3').code, 'line 3');
  const all = parseGithubFile(FILE, 'https://github.com/a/b/blob/main/x.txt');
  assert.deepEqual([all.from, all.to], [1, 5]);
});

test('parseGithubFile は、ファイルにない行の指定と、長すぎる範囲を受け付けない', () => {
  assert.throws(() => parseGithubFile(FILE, 'https://github.com/a/b/blob/main/x.txt#L4-L9'), /行/);
  assert.throws(() => parseGithubFile(FILE, 'https://github.com/a/b/blob/main/x.txt#L3-L2'), /行/);
  const long = Array.from({ length: 300 }, (_, i) => `l${i + 1}`).join('\n');
  assert.throws(() => parseGithubFile(long, 'https://github.com/a/b/blob/main/x.txt'), /行/);
});

test('renderGithub は、見出しと、元の行番号から始まる色づけしたコードを出す', async () => {
  const html = await renderGithub(parseGithubFile(FILE, 'https://github.com/octocat/Spoon-Knife/blob/main/src/a.ts#L2-L3'));
  assert.match(html, /<a href="https:\/\/github\.com\/octocat\/Spoon-Knife\/blob\/main\/src\/a\.ts#L2-L3"[^>]*>octocat\/Spoon-Knife\/src\/a\.ts<\/a>/);
  assert.match(html, /Lines 2 to 3 in main/);
  assert.ok(!html.includes('<b>'));
  // Shiki の style の中に入れる (style が 2 つあると、後ろが使われない)
  assert.match(html, /<pre class="shiki[^"]*" style="counter-reset: line 1;--line-digits: 1;--shiki-light/);
  assert.equal(html.match(/<pre [^>]*>/)[0].match(/ style=/g).length, 1);

  const sha = await renderGithub(parseGithubFile(FILE, 'https://github.com/a/b/blob/131575e703d4a4b911e569453babbde7529533a9/x.ts#L1-L2'));
  assert.match(sha, /Lines 1 to 2 in 131575e</);
});

test('GitHub のファイルの URL だけの行は、raw.githubusercontent.com と同じ形で取得して保存する', async () => {
  const url = 'https://github.com/octocat/Spoon-Knife/blob/main/README.md#L1-L2';
  const { html, saved, seen } = await render(`${url}\n`, {
    type: 'text/plain; charset=utf-8',
    body: FILE,
    endpoint: (base) => ({ github: base }),
  });
  assert.match(html, /<figure class="github-embed">/);
  assert.equal(seen[0], '/octocat/Spoon-Knife/main/README.md');
  assert.equal(saved[url].code, 'line 1\nline 2 <b>&</b>');
});

// --- Adventar のカレンダー

const CALENDAR = {
  height: 362,
  html: '<iframe src="https://adventar.org/calendars/13396/embed" width="100%" height="362"></iframe>\n',
  type: 'rich',
  url: 'https://adventar.org/calendars/13396/embed',
};

test('adventarUrl は、Adventar のカレンダーの URL だけを見分け、同じ形にそろえる', () => {
  for (const url of ['https://adventar.org/calendars/13396', 'https://adventar.org/calendars/13396/', 'https://adventar.org/calendars/13396?utm=x', 'https://adventar.org/calendars/13396/embed'])
    assert.equal(adventarUrl(url), 'https://adventar.org/calendars/13396', url);
  for (const url of ['https://adventar.org/', 'https://adventar.org/calendars/abc', 'https://adventar.org.example.com/calendars/1', 'https://example.com/calendars/13396'])
    assert.equal(adventarUrl(url), null, url);
});

test('parseAdventar は高さだけを取り出し、別のカレンダーや不正な高さを受け付けない', () => {
  const url = 'https://adventar.org/calendars/13396';
  assert.deepEqual(parseAdventar(CALENDAR, url), { kind: 'adventar', url, height: 362 });
  assert.throws(() => parseAdventar({ ...CALENDAR, url: 'https://adventar.org/calendars/1/embed' }, url));
  assert.throws(() => parseAdventar({ ...CALENDAR, height: '362" onload="alert(1)' }, url));
  assert.throws(() => parseAdventar({ ...CALENDAR, height: 0 }, url));
  assert.match(renderAdventar({ kind: 'adventar', url, height: 362 }), /^<iframe class="adventar-embed" src="https:\/\/adventar\.org\/calendars\/13396\/embed" height="362"/);
});

test('Adventar のカレンダーの URL だけの行は、公式の窓口から取得して枠になる', async () => {
  const { html, saved } = await render('https://adventar.org/calendars/13396\n', { ...json(CALENDAR), endpoint: (base) => ({ adventar: base }) });
  assert.match(html, /<iframe class="adventar-embed"/);
  assert.deepEqual(saved, { 'https://adventar.org/calendars/13396': { kind: 'adventar', url: 'https://adventar.org/calendars/13396', height: 362 } });
});
