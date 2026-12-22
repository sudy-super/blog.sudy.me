import { fileURLToPath } from 'node:url';
import { nameToEmoji } from 'gemoji';
import katex from 'katex';
import { defineMdastPlugin, type MdastVisitorFn } from 'satteri';
import sharp from 'sharp';
import type { Delete, Emphasis, Image, Link, Paragraph, PhrasingContent, Strong } from 'mdast';

const renderMath = (displayMode: boolean) => (node: { value: string }) => ({
  raw: katex.renderToString(node.value, {
    throwOnError: true,
    // 本文の「$10 から $20」を数式と取り違えたまま公開しないよう、数式の中の日本語は誤りにする (\text{...} で囲めば使える)
    strict: (code: string) => (code === 'unicodeTextInMathMode' ? 'error' : 'warn'),
    displayMode,
  }),
  mdxExpressions: false,
});

export const mathPlugin = defineMdastPlugin({
  name: 'katex',
  inlineMath: renderMath(false),
  math: renderMath(true),
});

const splitAtNewlines = (node: PhrasingContent): PhrasingContent[] =>
  node.type === 'text' && node.value.includes('\n')
    ? node.value
        .split('\n')
        .flatMap((value, i): PhrasingContent[] =>
          i ? [{ type: 'break' }, { type: 'text', value }] : [{ type: 'text', value }],
        )
    : [node];

const breakLines: MdastVisitorFn<Paragraph | Emphasis | Strong | Delete | Link> = (node, ctx) => {
  if (node.children.some((c) => c.type === 'text' && c.value.includes('\n'))) ctx.setField(node, 'children', node.children.flatMap(splitAtNewlines));
};

// 段落の中の改行を、そのまま改行にする (satteri 0.11.7 の配布物には features.breaks がまだない)。
// コードと生の HTML は text ではないので、改行はそのまま残る
export const breaksPlugin = defineMdastPlugin({
  name: 'breaks',
  paragraph: breakLines,
  emphasis: breakLines,
  strong: breakLines,
  delete: breakLines,
  link: breakLines,
});

declare module 'mdast' {
  interface ParagraphData {
    hProperties?: { className: string[] };
  }
  interface ImageData {
    hProperties?: { width: number };
  }
}

// 説明文の末尾の |数字 を画像の幅にする (Obsidian と同じ書き方: ![説明|300](./図.png))。
// Astro は img の width を画像の処理に渡し、その幅と 2 倍 (高解像度の画面向け) の画像を作る (astro.config.mjs の image.layout)
export const imageWidthPlugin = defineMdastPlugin({
  name: 'image-width',
  image(node) {
    const match = node.alt?.match(/^(.*)\|(\d+)$/);
    if (!match) return;
    return { ...node, alt: match[1], data: { ...node.data, hProperties: { width: Number(match[2]) } } };
  },
});

// :名前: を絵文字にする (:tada: → 🎉)。名前の一覧は GitHub と同じ (gemoji)。一覧にない名前はそのまま。
// 前後が英数字のとき (a:b:c、1:100:2) は変えない (GitHub は変えるが、技術記事で比や時刻が 🅱️ や 💯 に化けるのを防ぐ)。
// コードの中は text ではないので、変わらない
export const emojiPlugin = defineMdastPlugin({
  name: 'emoji',
  text(node) {
    const value = node.value.replace(/(?<![a-zA-Z0-9]):([a-z0-9_+-]+):(?![a-zA-Z0-9])/g, (whole, name: string) => nameToEmoji[name] ?? whole);
    if (value !== node.value) return { ...node, value };
  },
});

// 箇条書きの中の見出しは、ふつうの文字に戻す。字下げした - だけの行 (書きかけの空の子の項目) は、
// Markdown の決まりでは直前の行を見出しにする下線として読まれ、項目が大きい見出しに化ける
export const listHeadingPlugin = defineMdastPlugin({
  name: 'list-heading',
  heading(node, ctx) {
    if (ctx.parent(node)?.type === 'listItem') return { type: 'paragraph', children: node.children };
  },
});

// 「※」で始まる段落を注記にする (2 行目以降を「※」の後ろにそろえる。global.scss の .note)
export const notePlugin = defineMdastPlugin({
  name: 'note',
  paragraph(node) {
    const [first] = node.children;
    if (first?.type === 'text' && first.value.startsWith('※') && !node.data) return { ...node, data: { hProperties: { className: ['note'] } } };
  },
});

// 表の直前の、斜体だけの段落を、表の説明文にする (論文の慣習どおり、表の説明文は表の上)。
// breaksPlugin のあとに通す (先に通すと、説明文の中の改行が改行にならない)
export const tableCaptionPlugin = defineMdastPlugin({
  name: 'table-caption',
  paragraph(node, ctx) {
    const [only] = node.children;
    if (node.children.length !== 1 || only.type !== 'emphasis') return;
    const index = ctx.indexOf(node);
    if (index === undefined || ctx.parent(node)!.children[index + 1]?.type !== 'table') return;
    return { type: 'paragraph', data: { hProperties: { className: ['table-caption'] } }, children: only.children };
  },
});

// 同じ行に空白で区切って書いた画像 (2 枚以上) を、高さをそろえて横に並べる。
// 各 figure の flex を縦横の比 (幅 / 高さ) にすると、幅が縦横の比に比例して配られ、高さがそろう。
// 次の行の斜体が説明文になる。画像と同じ数なら画像ごと、1 つなら全体、画像の行を | で区切ると区切った組ごと
// (![](./a.png) ![](./b.png) | ![](./c.png) の次の行に *a と b* *c*)。
// 説明文の行も | で区切ると、空けたところは説明文なしになる (*a* | | *c*)。
// 段落は行ごとに読む。空行なしで続けて書いた前後の行 (文や 1 枚の画像) は、ふつうの段落として残す
// type だけの行を、| で区切った組に分ける。ほかの文字が混ざる行と、type がない行は null
const splitLine = <T extends 'image' | 'emphasis'>(line: PhrasingContent[] | undefined, type: T) => {
  type Item = Extract<PhrasingContent, { type: T }>;
  const groups: Item[][] = [[]];
  for (const node of line ?? []) {
    if (node.type === type) groups.at(-1)!.push(node as Item);
    else if (node.type === 'text' && /^[\s|]*$/.test(node.value)) for (const _ of node.value.matchAll(/\|/g)) groups.push([]);
    else return null;
  }
  return groups.flat().length ? groups : null;
};
const imageGroups = (line: PhrasingContent[]) => {
  const groups = splitLine(line, 'image');
  return groups && groups.flat().length >= 2 ? groups : null;
};

const IMAGE_GAP = 0.75; // rem。prose.scss の .image-row の gap と同じ
const imageRow = (children: object[]) => ({ type: 'imageRow', children, data: { hName: 'div', hProperties: { className: ['image-row'] } } });
const figure = (flex: string, children: object[]) => ({ type: 'figure', children, data: { hName: 'figure', hProperties: { style: `flex: ${flex}` } } });

export const imageRowPlugin = defineMdastPlugin({
  name: 'image-row',
  async paragraph(node, ctx) {
    const lines: PhrasingContent[][] = [[]];
    for (const child of node.children) child.type === 'break' ? lines.push([]) : lines.at(-1)!.push(child);
    if (!lines.some(imageGroups)) return;

    const row = async (written: Image[][], writtenCaptions: Emphasis[][]) => {
      const images = written.flat();
      const urls = images.map((i) => i.url).join(' ');
      if (written.some((group) => !group.length)) throw new Error(`横に並べた画像の | の前か後ろに、画像がありません: ${urls}`);
      if (writtenCaptions.length > 1 && writtenCaptions.some((cell) => cell.length > 1)) throw new Error(`説明文の行の | の 1 つの区切りに、説明文が 2 つ以上あります: ${urls}`);
      // | で区切った行は、空けたところ (undefined) も 1 つと数える
      const captions = writtenCaptions.length > 1 ? writtenCaptions.map((cell) => cell.at(0)) : writtenCaptions.flat();
      // | がなければ、説明文が 1 つのときは全体で 1 組、ほかは 1 枚ずつの組
      const groups = written.length > 1 ? written : captions.length === 1 ? [images] : images.map((image) => [image]);
      if (captions.length && captions.length !== groups.length)
        throw new Error(
          written.length > 1
            ? `横に並べた画像が | で ${groups.length} 組に分かれているのに、説明文が ${captions.length} つです: ${urls}`
            : `横に並べた画像が ${images.length} 枚あるのに、説明文が ${captions.length} つです。何枚かで 1 つの説明文にするときは、画像の行を | で区切ってください: ${urls}`,
        );
      const round = (n: number) => Number(n.toFixed(4));
      const figures = await Promise.all(
        groups.map(async (group, i) => {
          const ratios = await Promise.all(
            group.map(async (image) => {
              const { width, height } = await sharp(fileURLToPath(new URL(image.url, ctx.fileURL))).metadata();
              return width! / height!;
            }),
          );
          const text = captions[i];
          const caption = text ? [{ type: 'figcaption', children: text.children, data: { hName: 'figcaption' } }] : [];
          if (group.length === 1) return figure(`${round(ratios[0])}`, [group[0], ...caption]);
          // 幅の基準を組の中のすき間の合計にすると、残りの幅が縦横の比で配られ、ほかの組とも高さがそろう
          const flex = `${round(ratios.reduce((a, b) => a + b))} 1 ${IMAGE_GAP * (group.length - 1)}rem`;
          return figure(flex, [imageRow(group.map((image, j) => figure(`${round(ratios[j])}`, [image]))), ...caption]);
        }),
      );
      return imageRow(figures) as Parameters<typeof ctx.replaceNode>[1];
    };

    // 横並びの行 (と、その次の説明文の行) 以外は、改行でつなぎ直して、ふつうの段落にする
    const blocks: Parameters<typeof ctx.replaceNode>[1][] = [];
    let text: PhrasingContent[][] = [];
    const flush = () => {
      if (text.length) blocks.push({ type: 'paragraph', children: text.flatMap((line, i) => (i ? [{ type: 'break' }, ...line] : line)) as PhrasingContent[] });
      text = [];
    };
    for (let i = 0; i < lines.length; i++) {
      const groups = imageGroups(lines[i]);
      if (!groups) {
        text.push(lines[i]);
        continue;
      }
      const captions = splitLine(lines[i + 1], 'emphasis');
      if (captions) i++;
      flush();
      blocks.push(await row(groups, captions ?? []));
    }
    flush();
    ctx.replaceNode(node, blocks.flat());
  },
});
