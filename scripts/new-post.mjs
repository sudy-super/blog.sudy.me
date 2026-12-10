import fs from 'node:fs/promises';
import path from 'node:path';
import { slugError } from '../src/lib/slug.ts';

export async function createDraft(slug, draftsDir) {
  const error = slugError(slug);
  if (error) throw new Error(error);
  const dir = path.join(draftsDir, slug);
  // recursive を付けない: すでにあるフォルダでは mkdir が失敗し、上書きを防ぐ
  await fs.mkdir(dir).catch((e) => {
    throw e.code === 'EEXIST' ? new Error(`${dir} はすでにあります`) : e;
  });
  const file = path.join(dir, 'index.md');
  await fs.writeFile(file, '---\ntitle: ""\n---\n');
  return file;
}

if (import.meta.main) {
  const slug = process.argv[2];
  if (!slug) {
    console.error('使い方: npm run post:new <slug>');
    process.exit(1);
  }
  try {
    console.log(await createDraft(slug, 'drafts'));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
