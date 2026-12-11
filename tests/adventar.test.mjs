import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import { adventarUrl, createLinkCardPlugin, parseAdventar, renderAdventar } from '../src/lib/link-card.ts';

// Adventar の公式の窓口 (adventar.org/oembed) が返す形
const OEMBED = {
  height: 362,
  html: '<iframe src="https://adventar.org/calendars/13396/embed" width="100%" height="362"></iframe>\n',
  provider_name: 'Adventar',
  type: 'rich',
  url: 'https://adventar.org/calendars/13396/embed',
  width: '100%',
};

test('adventarUrl は、Adventar のカレンダーの URL だけを見分け、同じ形にそろえる', () => {
  for (const url of [
    'https://adventar.org/calendars/13396',
    'https://adventar.org/calendars/13396/',
    'https://adventar.org/calendars/13396?utm=x',
    'https://adventar.org/calendars/13396/embed',
  ])
    assert.equal(adventarUrl(url), 'https://adventar.org/calendars/13396', url);
  for (const url of [
    'https://adventar.org/',
    'https://adventar.org/users/1',
    'https://adventar.org/calendars/abc',
    'https://adventar.org.example.com/calendars/1',
    'https://example.com/calendars/13396',
  ])
    assert.equal(adventarUrl(url), null, url);
});

test('parseAdventar は、カレンダーの番号と高さだけを取り出す', () => {
  assert.deepEqual(parseAdventar(OEMBED, 'https://adventar.org/calendars/13396'), {
    kind: 'adventar',
    url: 'https://adventar.org/calendars/13396',
    height: 362,
  });
});

test('parseAdventar は、別のカレンダーや、高さのない応答を受け付けない', () => {
  const url = 'https://adventar.org/calendars/13396';
  assert.throws(() => parseAdventar({ ...OEMBED, url: 'https://adventar.org/calendars/1/embed' }, url));
  assert.throws(() => parseAdventar({ ...OEMBED, url: 'https://evil.example/calendars/13396/embed' }, url));
  assert.throws(() => parseAdventar({ ...OEMBED, height: '362" onload="alert(1)' }, url));
  assert.throws(() => parseAdventar({ ...OEMBED, height: 0 }, url));
});

test('renderAdventar は、応答の HTML を使わず、枠を自分で組み立てる', () => {
  const html = renderAdventar({ kind: 'adventar', url: 'https://adventar.org/calendars/13396', height: 362 });
  assert.match(html, /^<iframe class="adventar-embed" src="https:\/\/adventar\.org\/calendars\/13396\/embed"/);
  assert.match(html, / height="362"/);
  assert.match(html, / loading="lazy"/);
  assert.match(html, / title="[^"]+"/);
});

test('Adventar のカレンダーの URL だけの行は、公式の窓口から取得して枠になり、保存される', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.url);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(OEMBED));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const cacheFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'adventar-')), 'cache.json');
  fs.writeFileSync(cacheFile, '{}\n');
  try {
    const plugin = createLinkCardPlugin({
      cacheFile,
      save: true,
      endpoints: { adventar: `http://127.0.0.1:${server.address().port}/oembed` },
    });
    const { html } = await markdownToHtml('https://adventar.org/calendars/13396\n', { mdastPlugins: [plugin] });
    assert.match(html, /<iframe class="adventar-embed"/);
    assert.ok(!html.includes('class="link-card"'));
    assert.equal(new URL(seen[0], 'http://x').searchParams.get('url'), 'https://adventar.org/calendars/13396');
    assert.deepEqual(JSON.parse(fs.readFileSync(cacheFile, 'utf8')), {
      'https://adventar.org/calendars/13396': { kind: 'adventar', url: 'https://adventar.org/calendars/13396', height: 362 },
    });
  } finally {
    server.close();
  }
});
