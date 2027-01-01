import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/contrib/mhchem';
import { normalizeLatexDelimiters } from '../../lib/latexNormalize.js';

const REMARK_PLUGINS = [remarkMath];
const REHYPE_PLUGINS = [[rehypeKatex, { throwOnError: false, strict: false }]];

const h = React.createElement;

function buildComponents(inline) {
  return {
    p: ({ node: _node, children, ...props }) => (
      inline
        ? h('span', props, children)
        : h('p', { ...props, className: 'my-1 first:mt-0 last:mb-0 leading-relaxed' }, children)
    ),
    ul: ({ node: _node, children, ...props }) => (
      h('ul', { ...props, className: 'list-disc pl-4 my-1 space-y-0.5' }, children)
    ),
    ol: ({ node: _node, children, ...props }) => (
      h('ol', { ...props, className: 'list-decimal pl-4 my-1 space-y-0.5' }, children)
    ),
    li: ({ node: _node, children, ...props }) => (
      h('li', { ...props, className: 'leading-relaxed' }, children)
    ),
    h1: ({ node: _node, children, ...props }) => (
      h('h1', { ...props, className: 'text-sm font-bold text-white mt-2 mb-1' }, children)
    ),
    h2: ({ node: _node, children, ...props }) => (
      h('h2', { ...props, className: 'text-[13px] font-bold text-cyan-200 mt-2 mb-0.5' }, children)
    ),
    h3: ({ node: _node, children, ...props }) => (
      h('h3', { ...props, className: 'text-xs font-bold text-violet-200 mt-1.5 mb-0.5' }, children)
    ),
    blockquote: ({ node: _node, children, ...props }) => (
      h('blockquote', { ...props, className: 'border-l-2 border-violet-500/50 pl-2.5 my-1 text-slate-300 italic' }, children)
    ),
    strong: ({ node: _node, children, ...props }) => (
      h('strong', { ...props, className: 'text-white font-semibold' }, children)
    ),
    pre: ({ node: _node, children, ...props }) => (
      h('pre', { ...props, className: 'p-2.5 my-1.5 rounded-lg bg-void border border-violet-500/25 font-mono text-[11px] text-cyan-100 overflow-x-auto' }, children)
    ),
    code: ({ node: _node, className, children, ...props }) => {
      const isBlock = typeof className === 'string' && /language-/.test(className);
      return isBlock
        ? h('code', { ...props, className }, children)
        : h('code', { ...props, className: 'font-mono text-[11px] px-1 rounded bg-violet-500/15 text-cyan-200' }, children);
    },
    a: ({ node: _node, href, children, ...props }) => (
      inline
        ? h('span', { ...props, className: 'text-cyan-300 underline decoration-cyan-500/50' }, children)
        : h('a', { ...props, href, target: '_blank', rel: 'noopener noreferrer', className: 'text-cyan-300 hover:text-cyan-200 underline decoration-cyan-500/50' }, children)
    ),
  };
}

const BLOCK_COMPONENTS = buildComponents(false);
const INLINE_COMPONENTS = buildComponents(true);

/**
 * Single reusable Markdown + KaTeX/mhchem renderer used across Herta chat,
 * Curio cards, Inspect modal, and Repair drills.
 * Written without JSX so Node 22 `node --test` can import it directly.
 */
export function RichMathText({ text, inline = false, className = '' }) {
  const normalized = normalizeLatexDelimiters(text, { inline });
  if (!normalized) return null;

  const Wrapper = inline ? 'span' : 'div';
  const cls = `rich-math break-words ${className}`.trim();

  return h(
    Wrapper,
    { className: cls },
    h(
      ReactMarkdown,
      {
        remarkPlugins: REMARK_PLUGINS,
        rehypePlugins: REHYPE_PLUGINS,
        components: inline ? INLINE_COMPONENTS : BLOCK_COMPONENTS,
      },
      normalized,
    ),
  );
}
