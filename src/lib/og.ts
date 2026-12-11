import fs from 'node:fs/promises';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';

const WIDTH = 1200;
const HEIGHT = 630;

// 色は src/styles/global.scss の明るい配色と合わせる
const BACKGROUND = '#fafbfd';
const TEXT = '#172238';
const MUTED = '#5b6880';

// import.meta.url は使えない (ビルド後は dist 内のチャンクを指す)。npm の各コマンドはリポジトリの直下で動く
const FONT_DIR = 'node_modules/@fontsource/noto-sans-jp';

// Noto Sans JP は、字の範囲ごとに 120 個ほどのファイルに分かれている (unicode.json が、ファイルの名前と字の範囲の表)。
// 題名に出てくる字を含むファイルだけを読む
type Subset = { name: string; ranges: [number, number][] };

const subsets: Promise<Subset[]> = fs.readFile(`${FONT_DIR}/unicode.json`, 'utf8').then((json) =>
  Object.entries(JSON.parse(json) as Record<string, string>).map(([key, value]) => ({
    // 鍵は `[119]` か `latin` の形。ファイルの名前では角括弧が付かない
    name: key.replace(/^\[(.+)\]$/, '$1'),
    ranges: value.split(',').map((range): [number, number] => {
      const [from, to = from] = range.replace(/^U\+/i, '').split('-');
      return [parseInt(from, 16), parseInt(to, 16)];
    }),
  })),
);

const fontFiles = new Map<string, Promise<Buffer>>();
const loadFont = (name: string) => {
  if (!fontFiles.has(name)) fontFiles.set(name, fs.readFile(`${FONT_DIR}/files/noto-sans-jp-${name}-700-normal.woff`));
  return fontFiles.get(name)!;
};

// 題名を描くのに要るフォント。フォントにない字があれば、その字を示して失敗する
async function fontsFor(text: string) {
  const all = await subsets;
  const names = new Set<string>();
  const missing = new Set<string>();
  for (const char of text) {
    const code = char.codePointAt(0)!;
    // 空白と改行、字の形を切り替えるだけの符号 (異体字セレクタ) は、絵にならない
    if (/\s/.test(char) || (code >= 0xfe00 && code <= 0xfe0f)) continue;
    const subset = all.find((s) => s.ranges.some(([from, to]) => code >= from && code <= to));
    if (subset) names.add(subset.name);
    else missing.add(char);
  }
  // フォントにない字は四角で描かれてしまうので、気づかれないまま公開しないよう、ここで止める
  if (missing.size)
    throw new Error(`共有画像に使うフォント (Noto Sans JP) にない字が題名にあります: ${[...missing].join(' ')}`);
  // satori は、同じ名前のフォントを複数渡すと最初の 1 つしか使わない。ファイルごとに違う名前を付け、
  // その全部を font-family に並べる (ある字が先のフォントになければ、次のフォントで描かれる)
  return Promise.all(
    [...names].map(async (name) => ({ name: `noto-${name}`, data: await loadFont(name), weight: 700 as const, style: 'normal' as const })),
  );
}

const avatar = fs.readFile('src/assets/avatar.jpg');

type Node = { type: string; props: Record<string, unknown> };
const el = (type: string, style: Record<string, unknown>, children?: unknown, props = {}): Node => ({
  type,
  props: { style, children, ...props },
});

// PNG にする前の SVG (字は path として描かれる)。テストが、字が四角になっていないことを確かめるのに使う
export async function renderOgSvg(title: string): Promise<string> {
  // 隅の `blog.sudy.me` に使う字も含めて、必要なフォントを集める
  const fonts = await fontsFor(`${title}blog.sudy.me`);
  const icon = `data:image/jpeg;base64,${(await avatar).toString('base64')}`;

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
      fontFamily: fonts.map((font) => font.name).join(', '),
      fontWeight: 700,
    },
    [
      el(
        'div',
        {
          display: 'block',
          fontSize: 60,
          lineHeight: 1.4,
          letterSpacing: '-0.02em',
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

  return satori(tree as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts,
  });
}

export async function renderOgImage(title: string): Promise<Buffer> {
  return new Resvg(await renderOgSvg(title), { fitTo: { mode: 'width', value: WIDTH } }).render().asPng();
}
