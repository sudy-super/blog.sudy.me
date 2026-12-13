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

// src/styles/global.scss の明るい配色
const BACKGROUND = '#fafbfd';
const TEXT = '#172238';
const MUTED = '#5b6880';
const AVATAR_SIZE = 48;
const SITE = 'blog.sudy.me';

// パスはリポジトリの直下から (import.meta.url は、ビルド後は dist の中を指す)
const FONT_DIR = 'node_modules/@fontsource/noto-sans-jp';

// Noto Sans JP は、字の範囲ごとに 120 個ほどのファイルに分かれている (unicode.json が、名前と範囲の表)。
// 題名に出てくる字を含むファイルだけを読む
const subsets: Promise<{ name: string; ranges: [number, number][] }[]> = fs.readFile(`${FONT_DIR}/unicode.json`, 'utf8').then((json) =>
  Object.entries(JSON.parse(json) as Record<string, string>).map(([key, value]) => ({
    // 鍵は `[119]` か `latin`。ファイルの名前には角括弧が付かない
    name: key.replace(/^\[(.+)\]$/, '$1'),
    ranges: value.split(',').map((range): [number, number] => {
      const [from, to = from] = range.replace(/^U\+/i, '').split('-');
      return [parseInt(from, 16), parseInt(to, 16)];
    }),
  })),
);

const fontFiles = new Map<string, Promise<Buffer>>();
const loadFont = (name: string, weight: 500 | 700) => {
  const key = `${name}-${weight}`;
  if (!fontFiles.has(key)) fontFiles.set(key, fs.readFile(`${FONT_DIR}/files/noto-sans-jp-${name}-${weight}-normal.woff`));
  return fontFiles.get(key)!;
};

// text の字を含むファイルの名前。フォントにない字があれば止める
async function subsetsFor(text: string) {
  const all = await subsets;
  const names = new Set<string>();
  const missing = new Set<string>();
  for (const char of text) {
    const code = char.codePointAt(0)!;
    // 空白と異体字セレクタは、絵にならない
    if (/\s/.test(char) || (code >= 0xfe00 && code <= 0xfe0f)) continue;
    const subset = all.find((s) => s.ranges.some(([from, to]) => code >= from && code <= to));
    if (subset) names.add(subset.name);
    else missing.add(char);
  }
  // フォントにない字は四角で描かれるので、気づかれないまま公開しないよう止める
  if (missing.size)
    throw new Error(`共有画像に使うフォント (Noto Sans JP) にない字が題名にあります: ${[...missing].join(' ')}`);
  return names;
}

// 題名は太字 (700)、隅の文字は中くらいの太さ (500)。
// satori は、同じ名前で同じ太さのフォントを複数渡すと最初の 1 つしか使わない。ファイルごとに違う名前を付けて、全部を font-family に並べる
async function fontsFor(title: string) {
  const font = (name: string, weight: 500 | 700) =>
    loadFont(name, weight).then((data) => ({ name: `noto-${name}`, data, weight, style: 'normal' as const }));
  return Promise.all([
    ...[...(await subsetsFor(title))].map((name) => font(name, 700)),
    ...[...(await subsetsFor(SITE))].map((name) => font(name, 500)),
  ]);
}

const phrases = loadDefaultJapaneseParser();

// 文節の切れ目と空白でだけ折り返すよう、文節の中の字どうしの間に、改行を禁じる符号 (WORD JOINER) を挟む。
// 文節は BudouX (Google の、日本語を文節に区切る道具) で決める (PocoPota と同じ)
export function keepPhrases(title: string): string {
  return phrases
    .parse(title)
    .map((phrase) => [...phrase].reduce((out, char, i, chars) => out + (i && !/\s/.test(char) && !/\s/.test(chars[i - 1]) ? '\u2060' : '') + char, ''))
    .join('');
}

// 描く大きさに先に縮める。大きいまま埋め込むと、resvg が近くの画素しか見ずに縮めるので、線がギザギザになる
const avatar = sharp('src/assets/avatar.jpg').resize(AVATAR_SIZE, AVATAR_SIZE, { kernel: 'lanczos3' }).png().toBuffer();

const el = (type: string, style: Record<string, unknown>, children?: unknown, props = {}) => ({
  type,
  props: { style, children, ...props },
});

// 字は path として描かれる。テストが、字が四角になっていないことを確かめるのに使う
export async function renderOgSvg(title: string): Promise<string> {
  const fonts = await fontsFor(title);
  const icon = `data:image/png;base64,${(await avatar).toString('base64')}`;

  const tree = el(
    'div',
    {
      width: '100%',
      height: '100%',
      // satori の既定は content-box で、余白の分だけ画像の外へはみ出す
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      // 下の余白は、題名の上の見た目の余白 (指定の 96px に行の高さの分 20px が足される) とそろえる。
      // X のリンクカードは、スマートフォンでは下から約 108px に題名の帯を重ねるので、それより上になる
      padding: '96px 96px 116px',
      background: BACKGROUND,
      fontFamily: [...new Set(fonts.map((font) => font.name))].join(', '),
    },
    [
      el(
        'div',
        {
          display: 'block',
          fontSize: 56,
          fontWeight: 700,
          lineHeight: 1.6,
          letterSpacing: '-0.02em',
          color: TEXT,
          wordBreak: 'break-word',
          lineClamp: 3,
        },
        keepPhrases(title),
      ),
      el('div', { display: 'flex', alignItems: 'center', gap: 18 }, [
        el('img', { borderRadius: '50%' }, undefined, { src: icon, width: AVATAR_SIZE, height: AVATAR_SIZE }),
        el('div', { fontSize: 26, fontWeight: 500, letterSpacing: '0.12em', color: MUTED }, SITE),
      ]),
    ],
  );

  return satori(tree as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts,
  });
}

// どの題名と、どの作り方から作ったか。PNG の文字情報 (iTXt) として画像に書き込む。
// 作り方 (design) は、このファイルとアイコンの中身から計算した値。見た目を変えると変わり、保存した画像は古い扱いになる
export type OgSource = { title: string; design: string };

const SOURCE_KEY = 'og-source';
const SOURCE_PREFIX = Buffer.from(`${SOURCE_KEY}\0\0\0\0\0`, 'latin1');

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

// IHDR の直後に書き込む。iTXt の中身は「鍵、0、圧縮しない印 2 つ、言語と訳した鍵 (どちらも空)、UTF-8 の文字」
export const withOgSource = (png: Buffer, source: OgSource) => {
  const ihdrEnd = 8 + 4 + 4 + png.readUInt32BE(8) + 4;
  const data = Buffer.concat([SOURCE_PREFIX, Buffer.from(JSON.stringify(source), 'utf8')]);
  return Buffer.concat([png.subarray(0, ihdrEnd), chunk('iTXt', data), png.subarray(ihdrEnd)]);
};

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
  // 字は path なのでフォントは要らない。手元のフォントを読まないと、1 枚 3.6 秒が 0.03 秒になる
  const png = new Resvg(await renderOgSvg(title), { fitTo: { mode: 'width', value: WIDTH }, font: { loadSystemFonts: false } })
    .render()
    .asPng();
  return withOgSource(png, { title, design: await design });
}

// 記事のフォルダに保存して、記事と一緒にコミットする。ビルドは作らず配るだけなので、道具が変わっても公開した画像は変わらない
export const ogFile = (postDir: string) => path.join(postDir, 'og.png');

// いまの題名と作り方から作った画像でなければ、その理由を返す。
// 前後の空白は比べない (公開した記事では Astro が取り除き、下書きでは残す)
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

// 作ったら true
export async function ensureOgImage(postDir: string, title: string): Promise<boolean> {
  if (!(await ogMismatch(postDir, title))) return false;
  await fs.writeFile(ogFile(postDir), await renderOgImage(title.trim()));
  return true;
}
