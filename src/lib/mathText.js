import katex from 'katex';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Splits plain text into text, inline math ($...$), and display math ($$...$$)
 * segments while avoiding currency false positives like "$5 and $10" or "($5-$10)"
 * and unescaping "\$" into literal "$".
 */
export function splitMathSegments(text) {
  const src = String(text ?? '');
  if (!src) return [];

  const out = [];
  let buf = '';
  const flushBuf = () => {
    if (buf) {
      out.push({ type: 'text', value: buf });
      buf = '';
    }
  };

  let i = 0;
  while (i < src.length) {
    const ch = src[i];

    // Escaped literal dollar sign
    if (ch === '\\' && src[i + 1] === '$') {
      buf += '$';
      i += 2;
      continue;
    }

    // Display math: $$...$$ (multi-line allowed)
    if (ch === '$' && src[i + 1] === '$') {
      let end = -1;
      for (let j = i + 2; j < src.length - 1; j += 1) {
        if (src[j] === '\\' && src[j + 1] === '$') {
          j += 1;
          continue;
        }
        if (src[j] === '$' && src[j + 1] === '$') {
          end = j;
          break;
        }
      }
      if (end > i + 2) {
        const expr = src.slice(i + 2, end).trim();
        if (expr) {
          flushBuf();
          out.push({ type: 'math-display', value: expr });
          i = end + 2;
          continue;
        }
      }
      buf += '$$';
      i += 2;
      continue;
    }

    // Inline math: $...$ (single-line, trimmed boundaries, avoid currency)
    if (ch === '$') {
      const first = src[i + 1];
      if (first && !/\s/.test(first) && first !== '$') {
        let end = -1;
        for (let j = i + 1; j < src.length; j += 1) {
          if (src[j] === '\n' || src[j] === '\r') break;
          if (src[j] === '\\' && (src[j + 1] === '$' || src[j + 1] === '\\')) {
            j += 1;
            continue;
          }
          if (src[j] === '$') {
            end = j;
            break;
          }
        }
        if (end > i + 1) {
          const inner = src.slice(i + 1, end);
          const lastChar = inner[inner.length - 1];
          const nextChar = src[end + 1] || '';
          const validBoundary = !/\s/.test(lastChar) && !/\d/.test(nextChar);
          if (validBoundary && inner.trim()) {
            flushBuf();
            out.push({ type: 'math-inline', value: inner });
            i = end + 1;
            continue;
          }
        }
      }
      buf += '$';
      i += 1;
      continue;
    }

    buf += ch;
    i += 1;
  }

  flushBuf();
  return out;
}

/**
 * Renders a LaTeX expression to KaTeX HTML + MathML safely (throwOnError: false).
 */
export function renderMathToHtml(tex, displayMode = false) {
  const input = String(tex ?? '');
  try {
    return katex.renderToString(input, {
      displayMode: Boolean(displayMode),
      throwOnError: false,
      strict: 'ignore',
      output: 'htmlAndMathml',
    });
  } catch {
    return `<code>${escapeHtml(input)}</code>`;
  }
}
