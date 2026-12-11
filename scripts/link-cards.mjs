// 公開した記事の中の「URL だけの行」について、相手のページの題名などを取得して保存する。
// サイトの表示と同じプラグインを直接呼ぶので、どの行がカードになるかの判定は 1 か所にある。
// Astro のビルドを通さないので、開発サーバーの作業用のフォルダ (.astro) に触れない
import fs from 'node:fs/promises';
import path from 'node:path';
import { markdownToHtml } from 'satteri';
import { createLinkCardPlugin } from '../src/lib/link-card.ts';

export async function saveLinkCards(postsDir, cacheFile) {
  const plugin = createLinkCardPlugin({ cacheFile, save: true });
  const entries = await fs.readdir(postsDir, { withFileTypes: true });
  for (const entry of entries.filter((e) => e.isDirectory())) {
    const source = await fs.readFile(path.join(postsDir, entry.name, 'index.md'), 'utf8');
    await markdownToHtml(source, { mdastPlugins: [plugin] });
  }
}

if (import.meta.main) await saveLinkCards('src/content/posts', 'src/data/link-cards.json');
