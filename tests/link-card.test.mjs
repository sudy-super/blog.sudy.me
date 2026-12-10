import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMeta, renderCard } from '../src/lib/link-card.ts';

test('parseMeta は og の値を読み、文字参照を戻し、画像の URL を絶対にする', () => {
  const html =
    '<title>T</title><meta property="og:title" content="A &amp; B">' +
    '<meta property="og:description" content="D"><meta property="og:image" content="/i.png">';
  assert.deepEqual(parseMeta(html, 'https://ex.com/p'), {
    url: 'https://ex.com/p',
    title: 'A & B',
    description: 'D',
    image: 'https://ex.com/i.png',
    site: 'ex.com',
  });
});

test('parseMeta は、属性の順序と引用符が違っても読む', () => {
  const html = "<meta content='題名' property='og:title'><meta name=\"description\" content=\"説明\">";
  const meta = parseMeta(html, 'https://ex.com/');
  assert.equal(meta.title, '題名');
  assert.equal(meta.description, '説明');
});

test('parseMeta は、og がなければ <title> を使う', () => {
  assert.deepEqual(parseMeta('<title>\n  T &#x3042;&#12356;\n</title>', 'https://www.ex.com/a'), {
    url: 'https://www.ex.com/a',
    title: 'T あい',
    site: 'www.ex.com',
  });
});

test('parseMeta は、題名が取れなければ null を返す', () => {
  assert.equal(parseMeta('<p>no title</p>', 'https://ex.com/'), null);
  assert.equal(parseMeta('<title>   </title>', 'https://ex.com/'), null);
});

test('parseMeta は、http と https 以外の画像の URL を捨てる', () => {
  for (const src of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'file:///etc/passwd'])
    assert.equal(parseMeta(`<title>T</title><meta property="og:image" content="${src}">`, 'https://ex.com/').image, undefined, src);
});

test('renderCard は、取得した文字列を HTML として解釈させない', () => {
  const html = renderCard({
    url: 'https://ex.com/?a=1&b="2"',
    title: '<script>alert(1)</script>',
    description: '"><img src=x onerror=alert(1)>',
    image: 'https://ex.com/i.png?"onload="alert(1)',
    site: 'ex.com',
  });
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('"onload="'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('href="https://ex.com/?a=1&amp;b=&quot;2&quot;"'));
});

test('renderCard は link-card の枠を作り、画像がなければ img を出さない', () => {
  const html = renderCard({ url: 'https://ex.com/', title: 'T', site: 'ex.com' });
  assert.ok(html.includes('class="link-card"'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
  assert.ok(html.includes('target="_blank"'));
  assert.ok(!html.includes('<img'));
  assert.ok(renderCard({ url: 'https://ex.com/', title: 'T', site: 'ex.com', image: 'https://ex.com/i.png' }).includes('<img'));
});
