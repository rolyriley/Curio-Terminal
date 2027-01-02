/**
 * Pure syntax tokenizer for JS / ESP32 C++ Code Scratchpad.
 * Returns [{ type, text }] tokens so React renders highlighted spans cleanly
 * without dangerouslySetInnerHTML.
 */

const KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'switch', 'case',
  'break', 'continue', 'async', 'await', 'import', 'export', 'from', 'true', 'false', 'null',
  'void', 'int', 'float', 'double', 'bool', 'char', 'constexpr', 'uint8_t', 'uint16_t', 'uint32_t',
  'int32_t', 'String', 'struct', 'class', 'include', 'define', 'setup', 'loop', 'Serial', 'pinMode',
  'digitalWrite', 'analogWrite', 'delay', 'millis',
]);

export function tokenizeCode(source = '') {
  const code = String(source || '');
  const tokens = [];
  let i = 0;

  while (i < code.length) {
    const ch = code[i];
    // Line comment
    if (ch === '/' && code[i + 1] === '/') {
      const end = code.indexOf('\n', i);
      const stop = end === -1 ? code.length : end;
      tokens.push({ type: 'comment', text: code.slice(i, stop) });
      i = stop;
      continue;
    }
    // Block comment
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end === -1 ? code.length : end + 2;
      tokens.push({ type: 'comment', text: code.slice(i, stop) });
      i = stop;
      continue;
    }
    // String literal
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch;
      let j = i + 1;
      while (j < code.length && code[j] !== q) {
        if (code[j] === '\\') j += 1;
        j += 1;
      }
      tokens.push({ type: 'string', text: code.slice(i, Math.min(code.length, j + 1)) });
      i = j + 1;
      continue;
    }
    // Preprocessor directive
    if (ch === '#') {
      let j = i + 1;
      while (j < code.length && /[a-zA-Z_]/.test(code[j])) j += 1;
      tokens.push({ type: 'macro', text: code.slice(i, j) });
      i = j;
      continue;
    }
    // Number
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < code.length && /[0-9a-fA-FxX._]/.test(code[j])) j += 1;
      tokens.push({ type: 'number', text: code.slice(i, j) });
      i = j;
      continue;
    }
    // Identifier / keyword
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i + 1;
      while (j < code.length && /[a-zA-Z0-9_]/.test(code[j])) j += 1;
      const word = code.slice(i, j);
      tokens.push({ type: KEYWORDS.has(word) ? 'keyword' : 'ident', text: word });
      i = j;
      continue;
    }
    tokens.push({ type: 'plain', text: ch });
    i += 1;
  }

  return tokens;
}
