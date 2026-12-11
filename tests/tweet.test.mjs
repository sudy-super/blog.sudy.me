import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import { createLinkCardPlugin, parseTweet, renderTweet, tweetUrl } from '../src/lib/link-card.ts';

// X の公式の窓口 (publish.x.com/oembed) が返す形
const OEMBED = {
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
  for (const url of [
    'https://x.com/sudy_super',
    'https://x.com/home',
    'https://example.com/sudy_super/status/1',
    'https://x.com.example.com/a/status/1',
    'https://x.com/a/status/abc',
  ])
    assert.equal(tweetUrl(url), null, url);
});

test('parseTweet は、本文、名前、日付だけを取り出す', () => {
  assert.deepEqual(parseTweet(OEMBED), {
    kind: 'tweet',
    url: 'https://x.com/sudy_super/status/1846081119466508671',
    text: 'WORDとAC部屋に\n連行されてる pic.x.com/abc',
    lang: 'ja',
    author: 'sudy',
    handle: 'sudy_super',
    date: '2024年10月15日',
  });
});

test('parseTweet は、投稿の URL が X のものでない応答を受け付けない', () => {
  assert.throws(() => parseTweet({ ...OEMBED, url: 'https://evil.example/a/status/1' }));
  assert.throws(() => parseTweet({ ...OEMBED, html: '<p>引用がない</p>' }));
});

test('renderTweet は、X のスクリプトが埋め込みに置き換える引用を組み立て、取得した文字列を HTML として解釈させない', () => {
  const html = renderTweet({
    kind: 'tweet',
    url: 'https://x.com/sudy_super/status/1',
    text: '<script>alert(1)</script>\n2 行目 "引用符"',
    lang: 'ja',
    author: '<b>名前</b>',
    handle: 'sudy_super',
    date: '2024年10月15日',
  });
  assert.ok(html.startsWith('<blockquote class="twitter-tweet"'));
  assert.ok(html.includes('data-dnt="true"'));
  assert.ok(html.includes('href="https://x.com/sudy_super/status/1"'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<b>名前</b>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;<br>2 行目 &quot;引用符&quot;'));
});

test('X の投稿の URL だけの行は、公式の窓口から取得して引用になり、保存される', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.url);
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(OEMBED));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const cacheFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tweet-')), 'cache.json');
  fs.writeFileSync(cacheFile, '{}\n');
  try {
    const plugin = createLinkCardPlugin({
      cacheFile,
      save: true,
      endpoints: { x: `http://127.0.0.1:${server.address().port}/oembed` },
    });
    const source = 'https://twitter.com/sudy_super/status/1846081119466508671\n';
    const { html } = await markdownToHtml(source, { mdastPlugins: [plugin] });
    assert.match(html, /<blockquote class="twitter-tweet"/);
    assert.ok(!html.includes('class="link-card"'));
    // 公式の窓口へ、x.com の形にそろえた URL を渡している
    assert.equal(seen.length, 1);
    assert.equal(new URL(seen[0], 'http://x').searchParams.get('url'), OEMBED.url);
    // x.com の形にそろえた URL を鍵にして保存する
    const saved = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    assert.deepEqual(Object.keys(saved), [OEMBED.url]);
    assert.equal(saved[OEMBED.url].kind, 'tweet');

    // 2 回目は、保存した分を使い、取得しない (x.com と twitter.com のどちらの書き方でも)
    const again = createLinkCardPlugin({ cacheFile, save: true, endpoints: { x: 'http://127.0.0.1:1/' } });
    const second = await markdownToHtml('https://x.com/sudy_super/status/1846081119466508671\n', { mdastPlugins: [again] });
    assert.match(second.html, /<blockquote class="twitter-tweet"/);
    assert.equal(seen.length, 1);
  } finally {
    server.close();
  }
});
