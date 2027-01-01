import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { normalizeLatexDelimiters } from '../src/lib/latexNormalize.js';
import { RichMathText } from '../src/components/common/RichMathText.js';

const render = (text, opts = {}) => renderToStaticMarkup(React.createElement(RichMathText, { text, ...opts }));

test('normalizeLatexDelimiters converts \\(...\\) and \\[...\\] while skipping code blocks and inline code', () => {
  assert.equal(normalizeLatexDelimiters('Force is \\(F = ma\\).'), 'Force is $F = ma$.');
  assert.match(normalizeLatexDelimiters('Eq: \\[\\text{H}_2\\text{SO}_4\\]'), /\$\$\n\\text\{H\}_2\\text\{SO\}_4\n\$\$/);

  const withCode = 'Inline `\\(x+1\\)` and:\n```latex\n\\[y = mx + b\\]\n```\nReal \\(z^2\\)';
  const norm = normalizeLatexDelimiters(withCode);
  assert.match(norm, /`\\\(x\+1\\\)`/);
  assert.match(norm, /```latex\n\\\[y = mx \+ b\\\]\n```/);
  assert.match(norm, /Real \$z\^2\$/);

  // Escaped backslash before [ is preserved as literal \\[
  assert.equal(normalizeLatexDelimiters('Row \\\\[1]'), 'Row \\\\[1]');
});

test('RichMathText renders inline math, display chemistry, mhchem, and code safely', () => {
  const inlineHtml = render('$F = \\frac{mv^2}{r}$');
  assert.match(inlineHtml, /katex/);
  assert.doesNotMatch(inlineHtml, /\\\(|\\\[/);

  const displayChem = render('\\[\\text{H}_2\\text{SO}_4\\]');
  assert.match(displayChem, /katex-display/);
  assert.doesNotMatch(displayChem, /\\\[|\\\]/);

  const mhchem = render('$\\ce{H2SO4 -> 2H+ + SO4^2-}$');
  assert.match(mhchem, /katex/);

  const codeHtml = render('Use `\\(x\\)` or:\n```\n\\[y\\]\n```');
  assert.match(codeHtml, /<code[^>]*>\\\(x\\\)<\/code>/);
  assert.match(codeHtml, /<pre[^>]*><code[^>]*>\\\[y\\\]\n?<\/code><\/pre>/);
});

test('RichMathText handles unclosed streaming tokens with zero crashes and no raw \\[ or \\( delimiters', () => {
  const cases = [
    '$F = \\frac{m',
    '\\(a + b',
    '\\[\\text{H}_2',
    'Step 1: \\[\\int_0^1 x',
    'Partial \\(x^2 + \\frac{1',
  ];

  cases.forEach((sample) => {
    const html = render(sample);
    assert.equal(typeof html, 'string');
    assert.ok(html.length > 0);
    assert.doesNotMatch(html, /\\\[/);
    assert.doesNotMatch(html, /\\\(/);
  });
});

test('RichMathText inline mode renders paragraph inside span for CurioCard safety', () => {
  const html = render('Law: $V = I R$', { inline: true });
  assert.match(html, /^<span class="rich-math/);
  assert.match(html, /katex/);
  assert.doesNotMatch(html, /<p[\s>]/);
});
