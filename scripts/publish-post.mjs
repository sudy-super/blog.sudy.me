import fs from 'node:fs/promises';
import path from 'node:path';
import { slugError } from '../src/lib/slug.ts';
import { saveLinkCards } from './link-cards.mjs';

const pad = (n) => String(n).padStart(2, '0');

// toISOString は UTC に換算するので、日本時間の深夜だと前日になる
export const localDate = (now) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const value = (frontmatter, key) =>
  frontmatter.match(new RegExp(`^${key}:[ \\t]*(.*)$`, 'm'))?.[1].trim().replace(/^(["'])(.*)\1$/, '$2').trim();

export async function publishDraft(slug, draftsDir, postsDir, now) {
  const error = slugError(slug);
  if (error) throw new Error(error);
  const from = path.join(draftsDir, slug);
  const to = path.join(postsDir, slug);
  const source = await fs.readFile(path.join(from, 'index.md'), 'utf8').catch((e) => {
    throw e.code === 'ENOENT' ? new Error(`下書き ${from}/index.md がありません`) : e;
  });
  const match = source.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) throw new Error(`${from}/index.md の先頭に記事の項目 (--- で囲んだ部分) がありません`);
  let frontmatter = match[1];
  if (!value(frontmatter, 'title')) throw new Error('title が空です。題名を書いてから公開してください');
  if (await fs.stat(to).catch(() => null)) throw new Error(`${to} はすでにあります`);

  if (!value(frontmatter, 'date')) {
    const line = `date: ${localDate(now)}`;
    frontmatter = /^date:/m.test(frontmatter)
      ? frontmatter.replace(/^date:.*$/m, line)
      : frontmatter.replace(/^title:.*$/m, (title) => `${title}\n${line}`);
    await fs.writeFile(path.join(from, 'index.md'), `---\n${frontmatter}\n---\n${source.slice(match[0].length)}`);
  }
  await fs.rename(from, to);
  return path.join(to, 'index.md');
}

if (import.meta.main) {
  const slug = process.argv[2];
  if (!slug) {
    console.error('使い方: npm run post:publish <slug>');
    process.exit(1);
  }
  try {
    console.log(await publishDraft(slug, 'drafts', 'src/content/posts', new Date()));
    // 公開した記事のリンクカードの情報を取得して保存する (記事と一緒にコミットする)
    await saveLinkCards('src/content/posts', 'src/data/link-cards.json');
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
