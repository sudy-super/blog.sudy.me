import fs from 'node:fs/promises';
import path from 'node:path';
// Astro が記事の項目を読むのと同じ関数。自分で読むと、引用符や `#` の扱いが食い違い、
// ここで作った画像の題名と、ビルドが確かめる題名がかみ合わなくなる
import { parseFrontmatter } from '@astrojs/internal-helpers/frontmatter';
import { ensureOgImage } from '../src/lib/og.ts';

// 記事のフォルダ (dir/<slug>/index.md) ごとに、共有画像を保存する。image を指定した記事と、題名が空の下書きは飛ばす。
// 作った画像のパスを返す
export async function saveOgImages(dir) {
  const made = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const postDir = path.join(dir, entry.name);
    const source = await fs.readFile(path.join(postDir, 'index.md'), 'utf8').catch((e) => {
      if (e.code === 'ENOENT') return null;
      throw e;
    });
    if (source === null) continue;
    const { title, image } = parseFrontmatter(source).frontmatter;
    // 題名の型は、ビルドが確かめる (content.config.ts)。ここでは、文字列の題名だけを扱う
    if (typeof title !== 'string' || !title.trim() || image) continue;
    if (await ensureOgImage(postDir, title)) made.push(path.join(postDir, 'og.png'));
  }
  return made;
}

if (import.meta.main) {
  try {
    for (const dir of ['src/content/posts', 'drafts']) for (const file of await saveOgImages(dir)) console.log(file);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
