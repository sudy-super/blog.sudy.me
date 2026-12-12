import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { Resvg } from '@resvg/resvg-js';
import { loadDefaultJapaneseParser } from 'budoux';
import satori from 'satori';
import sharp from 'sharp';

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

// 隅のアイコンの、画像の中での大きさ (px)
const AVATAR_SIZE = 64;

// アイコンは、描く大きさに先に縮めてから埋め込む。
// 大きいまま埋め込むと、resvg が縮めるときに近くの画素しか見ないので、線がギザギザになる
const phrases = loadDefaultJapaneseParser();

// 題名を文節の切れ目でだけ折り返すため、文節の中の字どうしの間に、改行を禁じる符号 (WORD JOINER) を挟む。
// 文節は BudouX (Google の、日本語を文節に区切る道具) で決める (PocoPota と同じ)。英語の単語の間などの空白では、これまでどおり折り返す
export function keepPhrases(title: string): string {
  return phrases
    .parse(title)
    .map((phrase) => [...phrase].reduce((out, char, i, chars) => out + (i && !/\s/.test(char) && !/\s/.test(chars[i - 1]) ? '\u2060' : '') + char, ''))
    .join('');
}

const avatar = sharp('src/assets/avatar.jpg').resize(AVATAR_SIZE, AVATAR_SIZE, { kernel: 'lanczos3' }).png().toBuffer();

type Node = { type: string; props: Record<string, unknown> };
const el = (type: string, style: Record<string, unknown>, children?: unknown, props = {}): Node => ({
  type,
  props: { style, children, ...props },
});

// PNG にする前の SVG (字は path として描かれる)。テストが、字が四角になっていないことを確かめるのに使う
export async function renderOgSvg(title: string): Promise<string> {
  // 隅の `blog.sudy.me` に使う字も含めて、必要なフォントを集める
  const fonts = await fontsFor(`${title}blog.sudy.me`);
  const icon = `data:image/png;base64,${(await avatar).toString('base64')}`;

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
      // 題名の上は 112px 空ける (画像の高さの 18%)
      padding: '112px 80px 64px',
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
        keepPhrases(title),
      ),
      el('div', { display: 'flex', alignItems: 'center', gap: 20 }, [
        el('img', { borderRadius: '50%' }, undefined, { src: icon, width: AVATAR_SIZE, height: AVATAR_SIZE }),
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

// 共有画像を、どの題名と、どの作り方から作ったか。PNG の中の文字情報 (iTXt) として、画像に書き込んでおく。
// 作り方 (design) は、このファイルとアイコンの画像の中身から計算した値。配置や色を変えると変わり、保存した画像は古い扱いになる
export type OgSource = { title: string; design: string };

const SOURCE_KEY = 'og-source';
const SOURCE_PREFIX = Buffer.from(`${SOURCE_KEY}\0\0\0\0\0`, 'latin1');

// npm の各コマンドはリポジトリの直下で動く (FONT_DIR と同じ)
const design: Promise<string> = Promise.all([fs.readFile('src/lib/og.ts'), fs.readFile('src/assets/avatar.jpg')]).then((files) => {
  const hash = createHash('sha256');
  for (const file of files) hash.update(file);
  return hash.digest('hex').slice(0, 12);
});

const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([length, body, crc]);
};

// PNG の先頭の情報 (IHDR) の直後に書き込む。iTXt の中身は「鍵、区切りの 0、圧縮しない印 2 つ、言語と訳した鍵 (どちらも空)、UTF-8 の文字」
export const withOgSource = (png: Buffer, source: OgSource) => {
  const ihdrEnd = 8 + 4 + 4 + png.readUInt32BE(8) + 4;
  const data = Buffer.concat([SOURCE_PREFIX, Buffer.from(JSON.stringify(source), 'utf8')]);
  return Buffer.concat([png.subarray(0, ihdrEnd), chunk('iTXt', data), png.subarray(ihdrEnd)]);
};

// 共有画像に書き込んだ情報を読む。書き込まれていなければ null
export function readOgSource(png: Buffer): OgSource | null {
  for (let at = 8; at + 8 <= png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const data = png.subarray(at + 8, at + 8 + length);
    if (type === 'iTXt' && data.subarray(0, SOURCE_PREFIX.length).equals(SOURCE_PREFIX))
      return JSON.parse(data.subarray(SOURCE_PREFIX.length).toString('utf8'));
    if (type === 'IDAT') return null;
    at += 12 + length;
  }
  return null;
}

export async function renderOgImage(title: string): Promise<Buffer> {
  // 字は SVG の中で形 (path) として描かれているので、フォントは要らない。
  // 手元のフォントを読まないと、1 枚にかかる時間が 3.6 秒から 0.03 秒になる (出力は同じ)
  const png = new Resvg(await renderOgSvg(title), { fitTo: { mode: 'width', value: WIDTH }, font: { loadSystemFonts: false } })
    .render()
    .asPng();
  return withOgSource(png, { title, design: await design });
}

// 共有画像は、記事のフォルダに og.png として保存して、記事と一緒にコミットする。
// サイトのビルドは作らず、保存したものを配るだけにする (フォントや画像の処理の道具が変わっても、公開した画像は変わらない)
export const ogFile = (postDir: string) => path.join(postDir, 'og.png');

// 保存した画像が、いまの題名といまの作り方から作ったものでなければ、その理由を返す。
// 題名の前後の空白は比べない (公開した記事では Astro が取り除き、下書きでは残すので、そろえる)
export async function ogMismatch(postDir: string, title: string): Promise<string | null> {
  title = title.trim();
  const file = ogFile(postDir);
  const png = await fs.readFile(file).catch((e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
  if (!png) return `${file} がありません`;
  const saved = readOgSource(png);
  if (!saved) return `${file} に、どの題名から作ったかの情報がありません`;
  if (saved.title !== title) return `${file} は、題名「${saved.title}」から作った画像です (いまの題名は「${title}」)`;
  if (saved.design !== (await design)) return `${file} は、前の作り方 (src/lib/og.ts かアイコン) で作った画像です`;
  return null;
}

// 保存した画像がないか、題名が古ければ、作って保存する。作ったら true
export async function ensureOgImage(postDir: string, title: string): Promise<boolean> {
  if (!(await ogMismatch(postDir, title))) return false;
  await fs.writeFile(ogFile(postDir), await renderOgImage(title.trim()));
  return true;
}
