import fs from 'node:fs/promises';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';

const WIDTH = 1200;
const HEIGHT = 630;

// 色は src/styles の明るい配色と合わせる
const BACKGROUND = '#fbfbf8';
const TEXT = '#1f2328';
const MUTED = '#6b7280';
const BORDER = '#e5e7eb';

// import.meta.url は使えない (ビルド後は dist 内のチャンクを指す)。npm の各コマンドはリポジトリの直下で動く
const read = (file: string) => fs.readFile(file);

// フォントの読み込みは重い (1.6 MB) ので、ビルドの間に 1 回だけ行う。japanese のファイルは英数字も含む
const assets = Promise.all([
  read('node_modules/@fontsource/noto-sans-jp/files/noto-sans-jp-japanese-700-normal.woff'),
  read('src/assets/avatar.jpg'),
]);

type Node = { type: string; props: Record<string, unknown> };
const el = (type: string, style: Record<string, unknown>, children?: unknown, props = {}): Node => ({
  type,
  props: { style, children, ...props },
});

export async function renderOgImage(title: string): Promise<Buffer> {
  const [font, avatar] = await assets;
  const icon = `data:image/jpeg;base64,${avatar.toString('base64')}`;

  const tree = el(
    'div',
    {
      width: '100%',
      height: '100%',
      // satori の既定は content-box で、余白の分だけ箱が画像の外へはみ出す
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: '72px 80px 64px',
      background: BACKGROUND,
      borderBottom: `16px solid ${BORDER}`,
      fontFamily: 'Noto Sans JP',
      fontWeight: 700,
    },
    [
      el(
        'div',
        {
          display: 'block',
          fontSize: 60,
          lineHeight: 1.45,
          color: TEXT,
          wordBreak: 'break-word',
          // 4 行を超える分は省略記号にする
          lineClamp: 4,
        },
        title,
      ),
      el('div', { display: 'flex', alignItems: 'center', gap: 20 }, [
        el('img', { borderRadius: '50%' }, undefined, { src: icon, width: 64, height: 64 }),
        el('div', { fontSize: 30, color: MUTED }, 'blog.sudy.me'),
      ]),
    ],
  );

  const svg = await satori(tree as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts: [{ name: 'Noto Sans JP', data: font, weight: 700, style: 'normal' }],
  });
  return new Resvg(svg, { fitTo: { mode: 'width', value: WIDTH } }).render().asPng();
}
