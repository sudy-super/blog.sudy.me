import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import { createLinkCardPlugin, githubUrl, parseGithubFile, renderGithub } from '../src/lib/link-card.ts';

const FILE = 'line 1\nline 2 <b>&</b>\nline 3\nline 4\nline 5\n';

test('githubUrl は、GitHub のファイルの URL だけを見分ける', () => {
  assert.equal(githubUrl('https://github.com/octocat/Spoon-Knife/blob/main/README.md'), 'https://github.com/octocat/Spoon-Knife/blob/main/README.md');
  assert.equal(githubUrl('https://github.com/octocat/Spoon-Knife/blob/main/README.md#L1-L3'), 'https://github.com/octocat/Spoon-Knife/blob/main/README.md#L1-L3');
  assert.equal(githubUrl('https://github.com/octocat/Spoon-Knife/blob/main/src/a.ts#L7'), 'https://github.com/octocat/Spoon-Knife/blob/main/src/a.ts#L7');
  assert.equal(githubUrl('https://github.com/a/b/blob/d0dd1f61b33d64e29d8bc1372a94ef6a2fee76a9/x.py'), 'https://github.com/a/b/blob/d0dd1f61b33d64e29d8bc1372a94ef6a2fee76a9/x.py');
  for (const url of [
    'https://github.com/octocat/Spoon-Knife',
    'https://github.com/octocat/Spoon-Knife/tree/main/src',
    'https://github.com/octocat/Spoon-Knife/blob/main',
    'https://github.com/octocat/Spoon-Knife/blob/main/README.md?plain=1',
    'https://github.com/octocat/Spoon-Knife/blob/main/README.md#readme',
    'https://gist.github.com/octocat/1',
    'https://github.com.example.com/a/b/blob/main/x',
    'https://example.com/a/b/blob/main/x',
  ])
    assert.equal(githubUrl(url), null, url);
});

test('parseGithubFile は、指定した行だけを、行番号つきで取り出す', () => {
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
});

test('parseGithubFile は、1 行の指定と、行の指定なし (ファイル全体) を扱う', () => {
  const one = parseGithubFile(FILE, 'https://github.com/a/b/blob/main/x.txt#L3');
  assert.equal(one.code, 'line 3');
  assert.deepEqual([one.from, one.to], [3, 3]);
  const all = parseGithubFile(FILE, 'https://github.com/a/b/blob/main/x.txt');
  assert.equal(all.code, 'line 1\nline 2 <b>&</b>\nline 3\nline 4\nline 5');
  assert.deepEqual([all.from, all.to], [1, 5]);
});

test('parseGithubFile は、ファイルにない行の指定と、長すぎる範囲を受け付けない', () => {
  assert.throws(() => parseGithubFile(FILE, 'https://github.com/a/b/blob/main/x.txt#L4-L9'), /行/);
  assert.throws(() => parseGithubFile(FILE, 'https://github.com/a/b/blob/main/x.txt#L3-L2'), /行/);
  const long = Array.from({ length: 300 }, (_, i) => `l${i + 1}`).join('\n');
  assert.throws(() => parseGithubFile(long, 'https://github.com/a/b/blob/main/x.txt'), /行/);
});

test('renderGithub は、見出し (リポジトリ、パス、行の範囲) と、行番号つきの色づけしたコードを出す', async () => {
  const html = await renderGithub(parseGithubFile(FILE, 'https://github.com/octocat/Spoon-Knife/blob/main/src/a.ts#L2-L3'));
  assert.match(html, /^<figure class="github-embed">/);
  assert.match(html, /<a href="https:\/\/github\.com\/octocat\/Spoon-Knife\/blob\/main\/src\/a\.ts#L2-L3"[^>]*>octocat\/Spoon-Knife\/src\/a\.ts<\/a>/);
  assert.match(html, /Lines 2 to 3 in main/);
  // 取得した中身は、HTML として解釈させない (Shiki が記号を逃がす)
  assert.ok(!html.includes('<b>'));
  // 行番号は、元のファイルの行番号から始まる。Shiki の色の指定と同じ style の中に入れる (style が 2 つあると、後ろが使われない)
  assert.match(html, /<pre class="shiki[^"]*" style="counter-reset: line 1;--line-digits: 1;--shiki-light/);
  assert.equal(html.match(/<pre [^>]*>/)[0].match(/ style=/g).length, 1);
});

test('GitHub のファイルの URL だけの行は、取得して埋め込みになり、保存される', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.url);
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(FILE);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const cacheFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'github-')), 'cache.json');
  fs.writeFileSync(cacheFile, '{}\n');
  try {
    const plugin = createLinkCardPlugin({ cacheFile, save: true, endpoints: { github: `http://127.0.0.1:${server.address().port}` } });
    const url = 'https://github.com/octocat/Spoon-Knife/blob/main/README.md#L1-L2';
    const { html } = await markdownToHtml(`${url}\n`, { mdastPlugins: [plugin] });
    assert.match(html, /<figure class="github-embed">/);
    assert.ok(!html.includes('class="link-card"'));
    // 取得先は raw.githubusercontent.com と同じ形 (blob/ を外した残り)
    assert.equal(seen[0], '/octocat/Spoon-Knife/main/README.md');
    assert.equal(JSON.parse(fs.readFileSync(cacheFile, 'utf8'))[url].code, 'line 1\nline 2 <b>&</b>');
  } finally {
    server.close();
  }
});

test('renderGithub は、コミットの値を先頭の 7 文字にして出す', async () => {
  const url = 'https://github.com/a/b/blob/131575e703d4a4b911e569453babbde7529533a9/x.ts#L1-L2';
  const html = await renderGithub(parseGithubFile(FILE, url));
  assert.match(html, /Lines 1 to 2 in 131575e</);
  assert.ok(html.includes(`href="${url}"`));
});

