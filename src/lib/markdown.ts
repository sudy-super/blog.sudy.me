import katex from 'katex';
import { defineMdastPlugin, type MdastVisitorFn } from 'satteri';
import type { Delete, Emphasis, Link, Paragraph, PhrasingContent, Strong } from 'mdast';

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
}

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

