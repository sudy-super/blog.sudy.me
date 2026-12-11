import katex from 'katex';
import { defineMdastPlugin, type MdastVisitorFn } from 'satteri';
import type { Delete, Emphasis, Link, Paragraph, PhrasingContent, Strong } from 'mdast';

const renderMath = (displayMode: boolean) => (node: { value: string }) => ({
  raw: katex.renderToString(node.value, {
    // 数式の誤りを赤字で出さず、ビルドを止める
    throwOnError: true,
    // 数式の中に日本語をそのまま書くとエラーにする。本文の「$10 から $20」を数式と取り違えたまま公開しないため。
    // 数式の中で日本語を使うときは \text{...} で囲む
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

const hasNewline = (node: PhrasingContent) => node.type === 'text' && node.value.includes('\n');

const splitAtNewlines = (node: PhrasingContent): PhrasingContent[] =>
  node.type === 'text' && node.value.includes('\n')
    ? node.value
        .split('\n')
        .flatMap((value, i): PhrasingContent[] =>
          i ? [{ type: 'break' }, { type: 'text', value }] : [{ type: 'text', value }],
        )
    : [node];

const breakLines: MdastVisitorFn<Paragraph | Emphasis | Strong | Delete | Link> = (node, ctx) => {
  if (node.children.some(hasNewline)) ctx.setField(node, 'children', node.children.flatMap(splitAtNewlines));
};

// satteri の features.breaks は npm の配布物 (0.11.7) にまだ入っていないので、同じ変換を自前で行う。
// コードと生の HTML は text ではないノードなので、改行はそのまま残る。
export const breaksPlugin = defineMdastPlugin({
  name: 'breaks',
  paragraph: breakLines,
  emphasis: breakLines,
  strong: breakLines,
  delete: breakLines,
  link: breakLines,
});

// HTML にするときに付ける属性。mdast の型は、この項目を使う側が宣言を足す作りになっている
declare module 'mdast' {
  interface ParagraphData {
    hProperties?: { className: string[] };
  }
}

// 表の直後の、斜体だけの段落を、表の説明文にする。書き方は「表、空行、*説明文*」。
// 画像の説明文と違って空行が要る (空行がないと、Markdown の決まりで、その行が表の最後の行になる)。
// breaksPlugin のあとに通す (先に通すと、置き換えた要素の中の改行が、改行にならない)
export const tableCaptionPlugin = defineMdastPlugin({
  name: 'table-caption',
  paragraph(node, ctx) {
    const [only] = node.children;
    if (node.children.length !== 1 || only.type !== 'emphasis') return;
    const index = ctx.indexOf(node);
    if (index === undefined || ctx.parent(node)!.children[index - 1]?.type !== 'table') return;
    // 斜体の印を外し、中身だけを専用のクラスの段落に入れる
    return { type: 'paragraph', data: { hProperties: { className: ['table-caption'] } }, children: only.children };
  },
});

