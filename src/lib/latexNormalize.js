/**
 * Code-block-aware LaTeX delimiter normalizer for remark-math.
 *
 * Converts `\(...\)` -> `$...$` and `\[...\]` -> `$$...$$` outside fenced
 * code blocks (``` / ~~~) and inline backtick code spans so code stays verbatim.
 * Unclosed streaming `\(` / `\[` tokens are converted to `$` / `$$` so raw
 * LaTeX bracket/paren delimiters never leak during live streaming.
 */
export function normalizeLatexDelimiters(text, { inline = false } = {}) {
  const src = String(text ?? '');
  if (!src) return '';

  let out = '';
  let i = 0;
  let atLineStart = true;

  while (i < src.length) {
    // 1. Fenced code blocks (``` or ~~~ at line start with up to 3 leading spaces)
    if (atLineStart) {
      let j = i;
      while (j < src.length && j - i < 3 && src[j] === ' ') j += 1;
      const ch = src[j];
      if (ch === '`' || ch === '~') {
        let k = j;
        while (k < src.length && src[k] === ch) k += 1;
        const fenceLen = k - j;
        if (fenceLen >= 3) {
          // Consume opening fence line
          let lineEnd = src.indexOf('\n', k);
          if (lineEnd === -1) {
            out += src.slice(i);
            break;
          }
          out += src.slice(i, lineEnd + 1);
          i = lineEnd + 1;

          // Consume lines until matching closing fence or EOF
          while (i < src.length) {
            let nextNl = src.indexOf('\n', i);
            const rawLine = nextNl === -1 ? src.slice(i) : src.slice(i, nextNl + 1);
            const lineContent = nextNl === -1 ? rawLine : rawLine.slice(0, -1);
            out += rawLine;
            i = nextNl === -1 ? src.length : nextNl + 1;

            let p = 0;
            while (p < lineContent.length && p < 3 && lineContent[p] === ' ') p += 1;
            let q = p;
            while (q < lineContent.length && lineContent[q] === ch) q += 1;
            if (q - p >= fenceLen && /^[ \t\r]*$/.test(lineContent.slice(q))) {
              break;
            }
          }
          atLineStart = true;
          continue;
        }
      }
    }

    const ch = src[i];

    // 2. Inline code spans (`...`, ``...``, etc.)
    if (ch === '`') {
      let k = i;
      while (k < src.length && src[k] === '`') k += 1;
      const tickLen = k - i;
      const closer = '`'.repeat(tickLen);
      let searchPos = k;
      let closeIdx = -1;
      while (searchPos < src.length) {
        const hit = src.indexOf(closer, searchPos);
        if (hit === -1) break;
        const beforeOk = src[hit - 1] !== '`';
        const afterOk = src[hit + tickLen] !== '`';
        if (beforeOk && afterOk) {
          closeIdx = hit;
          break;
        }
        searchPos = hit + 1;
      }
      if (closeIdx !== -1) {
        const span = src.slice(i, closeIdx + tickLen);
        out += span;
        atLineStart = span.endsWith('\n');
        i = closeIdx + tickLen;
        continue;
      }
      out += closer;
      atLineStart = false;
      i = k;
      continue;
    }

    // 3. Escaped backslash pair (preserve `\\` so `\\[` is not treated as `\[`)
    if (ch === '\\' && src[i + 1] === '\\') {
      out += '\\\\';
      atLineStart = false;
      i += 2;
      continue;
    }

    // 4. Display math: \[ ... \]
    if (ch === '\\' && src[i + 1] === '[') {
      let closeIdx = -1;
      for (let j = i + 2; j < src.length - 1; j += 1) {
        if (src[j] === '\\' && src[j + 1] === '\\') {
          j += 1;
          continue;
        }
        if (src[j] === '\\' && src[j + 1] === ']') {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx !== -1) {
        const inner = src.slice(i + 2, closeIdx).trim();
        if (inner) {
          if (inline) {
            out += `$$${inner}$$`;
          } else {
            const needLead = out.length > 0 && !out.endsWith('\n\n')
              ? (out.endsWith('\n') ? '\n' : '\n\n')
              : '';
            out += `${needLead}$$\n${inner}\n$$\n\n`;
            atLineStart = true;
          }
        }
        i = closeIdx + 2;
        if (!inline) {
          while (i < src.length && (src[i] === '\r' || src[i] === '\n')) i += 1;
        }
        continue;
      }
      // Unclosed streaming token: avoid leaving raw `\[`
      if (inline) {
        out += '$$';
        atLineStart = false;
      } else {
        const needLead = out.length > 0 && !out.endsWith('\n\n')
          ? (out.endsWith('\n') ? '\n' : '\n\n')
          : '';
        out += `${needLead}$$\n`;
        atLineStart = true;
      }
      i += 2;
      continue;
    }

    // 5. Inline math: \( ... \)
    if (ch === '\\' && src[i + 1] === '(') {
      let closeIdx = -1;
      for (let j = i + 2; j < src.length - 1; j += 1) {
        if (src[j] === '\\' && src[j + 1] === '\\') {
          j += 1;
          continue;
        }
        if (src[j] === '\\' && src[j + 1] === ')') {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx !== -1) {
        const inner = src.slice(i + 2, closeIdx).trim();
        if (inner) out += `$${inner}$`;
        atLineStart = false;
        i = closeIdx + 2;
        continue;
      }
      // Unclosed streaming token: avoid leaving raw `\(`
      out += '$';
      atLineStart = false;
      i += 2;
      continue;
    }

    out += ch;
    atLineStart = ch === '\n';
    i += 1;
  }

  return out;
}
