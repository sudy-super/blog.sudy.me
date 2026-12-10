import katex from 'katex';
import { defineMdastPlugin, type MdastVisitorFn } from 'satteri';
import type { Delete, Emphasis, Link, Paragraph, PhrasingContent, Strong } from 'mdast';

const renderMath = (displayMode: boolean) => (node: { value: string }) => ({
  // throwOnError: 数式の誤りを赤字で出さず、ビルドを止める
  raw: katex.renderToString(node.value, { throwOnError: true, displayMode }),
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
