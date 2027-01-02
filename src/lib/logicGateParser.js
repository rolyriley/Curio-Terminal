/**
 * Zero-eval recursive-descent Boolean expression parser & truth-table generator.
 * Supports AND, OR, NOT, NAND, NOR, XOR, XNOR, symbols (&, |, !, ~, ^), 0/1, parens.
 * Caps variables at 5 (32 rows) for instant IGCSE CS logic-gate verification.
 */

const OP_WORDS = new Set(['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR']);
const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor', 'eval', 'Function']);

function tokenizeBoolean(raw) {
  const src = String(raw || '').trim();
  if (!src) throw new Error('Enter a Boolean expression (e.g. (A AND B) OR NOT C).');
  if (src.length > 256) throw new Error('Expression too long.');

  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === '(' || ch === ')') { tokens.push({ type: 'paren', value: ch }); i += 1; continue; }
    if (ch === '0' || ch === '1') { tokens.push({ type: 'bool', value: ch === '1' }); i += 1; continue; }
    if (ch === '!' || ch === '~' || ch === '¬') { tokens.push({ type: 'op', value: 'NOT' }); i += 1; continue; }
    if (ch === '&' || ch === '·' || ch === '∧') { tokens.push({ type: 'op', value: 'AND' }); i += 1; continue; }
    if (ch === '|' || ch === '+' || ch === '∨') { tokens.push({ type: 'op', value: 'OR' }); i += 1; continue; }
    if (ch === '^' || ch === '⊕') { tokens.push({ type: 'op', value: 'XOR' }); i += 1; continue; }
    if (/[a-zA-Z_]/.test(ch)) {
      let word = '';
      while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) word += src[i++];
      if (FORBIDDEN.has(word)) throw new Error(`Disallowed identifier "${word}".`);
      const upper = word.toUpperCase();
      if (OP_WORDS.has(upper)) {
        tokens.push({ type: 'op', value: upper });
      } else if (upper === 'TRUE') {
        tokens.push({ type: 'bool', value: true });
      } else if (upper === 'FALSE') {
        tokens.push({ type: 'bool', value: false });
      } else {
        tokens.push({ type: 'var', name: word.length <= 2 ? upper : word });
      }
      continue;
    }
    throw new Error(`Unexpected character "${ch}".`);
  }
  return tokens;
}

function evalAst(node, env) {
  if (node.type === 'bool') return node.value;
  if (node.type === 'var') return Boolean(env[node.name]);
  if (node.type === 'not') return !evalAst(node.arg, env);
  const l = evalAst(node.left, env);
  const r = evalAst(node.right, env);
  switch (node.op) {
    case 'AND': return l && r;
    case 'NAND': return !(l && r);
    case 'OR': return l || r;
    case 'NOR': return !(l || r);
    case 'XOR': return l !== r;
    case 'XNOR': return l === r;
    default: return false;
  }
}

export function generateTruthTable(expression) {
  try {
    const tokens = tokenizeBoolean(expression);
    let pos = 0;
    const varSet = new Set();

    const peek = () => tokens[pos] || null;
    const take = () => tokens[pos++];

    // Precedence (low -> high): OR/NOR -> XOR/XNOR -> AND/NAND -> NOT -> Primary
    const parseOr = () => {
      let node = parseXor();
      while (peek()?.type === 'op' && (peek().value === 'OR' || peek().value === 'NOR')) {
        const op = take().value;
        node = { type: 'bin', op, left: node, right: parseXor() };
      }
      return node;
    };

    const parseXor = () => {
      let node = parseAnd();
      while (peek()?.type === 'op' && (peek().value === 'XOR' || peek().value === 'XNOR')) {
        const op = take().value;
        node = { type: 'bin', op, left: node, right: parseAnd() };
      }
      return node;
    };

    const parseAnd = () => {
      let node = parseNot();
      while (peek()?.type === 'op' && (peek().value === 'AND' || peek().value === 'NAND')) {
        const op = take().value;
        node = { type: 'bin', op, left: node, right: parseNot() };
      }
      return node;
    };

    const parseNot = () => {
      if (peek()?.type === 'op' && peek().value === 'NOT') {
        take();
        return { type: 'not', arg: parseNot() };
      }
      return parsePrimary();
    };

    const parsePrimary = () => {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of Boolean expression.');
      if (tok.type === 'bool') { take(); return { type: 'bool', value: tok.value }; }
      if (tok.type === 'var') {
        take();
        varSet.add(tok.name);
        return { type: 'var', name: tok.name };
      }
      if (tok.type === 'paren' && tok.value === '(') {
        take();
        const inner = parseOr();
        if (!(peek()?.type === 'paren' && peek().value === ')')) {
          throw new Error('Missing closing ")".');
        }
        take();
        return inner;
      }
      throw new Error(`Unexpected token "${tok.value ?? tok.name}".`);
    };

    const ast = parseOr();
    if (pos < tokens.length) {
      throw new Error(`Unexpected trailing token "${tokens[pos].value ?? tokens[pos].name}".`);
    }

    const variables = Array.from(varSet).sort();
    if (variables.length > 5) {
      return {
        ok: false,
        variables,
        rows: [],
        minterms: [],
        canonicalSop: '',
        error: `Too many variables (${variables.length}). Maximum supported is 5 (32 rows).`,
      };
    }

    const rowCount = 1 << variables.length;
    const rows = [];
    const minterms = [];
    const sopTerms = [];

    for (let mask = 0; mask < rowCount; mask += 1) {
      const env = {};
      const inputs = {};
      variables.forEach((v, idx) => {
        const bit = Boolean((mask >> (variables.length - 1 - idx)) & 1);
        env[v] = bit;
        inputs[v] = bit ? 1 : 0;
      });
      const out = evalAst(ast, env) ? 1 : 0;
      rows.push({ index: mask, inputs, output: out });
      if (out === 1) {
        minterms.push(mask);
        if (variables.length > 0) {
          sopTerms.push(
            variables.map((v) => (inputs[v] ? v : `NOT ${v}`)).join(' AND '),
          );
        }
      }
    }

    return {
      ok: true,
      expression: String(expression || '').trim(),
      variables,
      rows,
      minterms,
      canonicalSop: sopTerms.length > 0 ? sopTerms.join('  OR  ') : (minterms.length > 0 ? '1' : '0'),
      error: '',
    };
  } catch (err) {
    return {
      ok: false,
      expression: String(expression || '').trim(),
      variables: [],
      rows: [],
      minterms: [],
      canonicalSop: '',
      error: err?.message || 'Invalid Boolean expression.',
    };
  }
}
