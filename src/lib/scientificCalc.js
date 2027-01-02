/**
 * Zero-eval recursive-descent scientific calculator + base converter (BIN/DEC/HEX).
 * Supports DEG/RAD, trig/inverse trig, ln/log/log2/exp/sqrt/cbrt/abs, ^, postfix !,
 * SI suffixes (n, u, µ, m, k, M, G), constants (pi, e, ans), and implicit multiplication.
 */

const SI_SUFFIXES = Object.freeze({
  n: 1e-9,
  u: 1e-6,
  'µ': 1e-6,
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
});

const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor', 'eval', 'Function', 'window', 'document', 'globalThis']);

function factorial(n) {
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n || n > 170) return NaN;
  let acc = 1;
  for (let i = 2; i <= n; i += 1) acc *= i;
  return acc;
}

function tokenizeCalc(raw) {
  const src = String(raw || '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .trim();
  if (!src) throw new Error('Enter an expression.');
  if (src.length > 256) throw new Error('Expression too long.');

  const tokens = [];
  let i = 0;

  const maybeImplicitMul = (nextType) => {
    const prev = tokens[tokens.length - 1];
    if (!prev) return;
    const prevEndsValue = prev.type === 'num' || prev.type === 'const' || (prev.type === 'sym' && (prev.value === ')' || prev.value === '!'));
    const nextStartsValue = nextType === 'num' || nextType === 'ident' || nextType === 'lparen';
    if (prevEndsValue && nextStartsValue) {
      tokens.push({ type: 'sym', value: '*' });
    }
  };

  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let seenDot = false;
      while (i < src.length && (/[0-9]/.test(src[i]) || (src[i] === '.' && !seenDot))) {
        if (src[i] === '.') seenDot = true;
        numStr += src[i];
        i += 1;
      }
      // Scientific notation (only if followed by optional +/- and digits)
      if (i < src.length && (src[i] === 'e' || src[i] === 'E')) {
        const mark = i;
        let expStr = src[i++];
        if (i < src.length && (src[i] === '+' || src[i] === '-')) expStr += src[i++];
        let hasDig = false;
        while (i < src.length && /[0-9]/.test(src[i])) {
          expStr += src[i++];
          hasDig = true;
        }
        if (hasDig) numStr += expStr;
        else i = mark;
      }
      let value = Number(numStr);
      if (!Number.isFinite(value)) throw new Error(`Invalid number "${numStr}".`);
      // Optional SI prefix immediately after number (when not followed by another identifier letter)
      if (i < src.length && Object.prototype.hasOwnProperty.call(SI_SUFFIXES, src[i])) {
        const after = src[i + 1] || '';
        if (!/[a-zA-Z0-9_]/.test(after)) {
          value *= SI_SUFFIXES[src[i]];
          i += 1;
        }
      }
      maybeImplicitMul('num');
      tokens.push({ type: 'num', value });
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let name = '';
      while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) {
        name += src[i++];
      }
      if (FORBIDDEN.has(name)) throw new Error(`Disallowed identifier "${name}".`);
      const lower = name.toLowerCase();
      maybeImplicitMul('ident');
      if (lower === 'pi' || lower === 'e' || lower === 'ans') {
        tokens.push({ type: 'const', name: lower });
      } else {
        tokens.push({ type: 'ident', name: lower });
      }
      continue;
    }

    if (ch === '(') {
      maybeImplicitMul('lparen');
      tokens.push({ type: 'sym', value: '(' });
      i += 1;
      continue;
    }

    if ('+-*/^%!)'.includes(ch)) {
      tokens.push({ type: 'sym', value: ch });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character "${ch}".`);
  }

  return tokens;
}

export function evaluateScientific(expression, { angleMode = 'DEG', ans = 0 } = {}) {
  try {
    const tokens = tokenizeCalc(expression);
    let pos = 0;
    const toRad = (x) => (angleMode === 'DEG' ? (x * Math.PI) / 180 : x);
    const fromRad = (x) => (angleMode === 'DEG' ? (x * 180) / Math.PI : x);

    const FUNCS = {
      sin: (x) => Math.sin(toRad(x)),
      cos: (x) => Math.cos(toRad(x)),
      tan: (x) => Math.tan(toRad(x)),
      asin: (x) => fromRad(Math.asin(x)),
      acos: (x) => fromRad(Math.acos(x)),
      atan: (x) => fromRad(Math.atan(x)),
      ln: (x) => Math.log(x),
      log: (x) => Math.log10(x),
      log10: (x) => Math.log10(x),
      log2: (x) => Math.log2(x),
      exp: (x) => Math.exp(x),
      sqrt: (x) => Math.sqrt(x),
      cbrt: (x) => Math.cbrt(x),
      abs: (x) => Math.abs(x),
    };

    const peek = () => tokens[pos] || null;
    const take = () => tokens[pos++];

    const parseAdd = () => {
      let left = parseMul();
      while (peek()?.type === 'sym' && (peek().value === '+' || peek().value === '-')) {
        const op = take().value;
        const right = parseMul();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const parseMul = () => {
      let left = parseUnary();
      while (peek()?.type === 'sym' && (peek().value === '*' || peek().value === '/' || peek().value === '%')) {
        const op = take().value;
        const right = parseUnary();
        if (op === '*') left *= right;
        else if (op === '/') left = right === 0 ? NaN : left / right;
        else left = right === 0 ? NaN : left % right;
      }
      return left;
    };

    const parseUnary = () => {
      if (peek()?.type === 'sym' && (peek().value === '+' || peek().value === '-')) {
        const op = take().value;
        const val = parseUnary();
        return op === '-' ? -val : val;
      }
      return parsePower();
    };

    const parsePower = () => {
      let base = parsePostfix();
      if (peek()?.type === 'sym' && peek().value === '^') {
        take();
        const exp = parseUnary();
        base = Math.pow(base, exp);
      }
      return base;
    };

    const parsePostfix = () => {
      let val = parsePrimary();
      while (peek()?.type === 'sym' && peek().value === '!') {
        take();
        val = factorial(val);
      }
      return val;
    };

    const parsePrimary = () => {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of expression.');
      if (tok.type === 'num') {
        take();
        return tok.value;
      }
      if (tok.type === 'const') {
        take();
        if (tok.name === 'pi') return Math.PI;
        if (tok.name === 'e') return Math.E;
        return Number.isFinite(Number(ans)) ? Number(ans) : 0;
      }
      if (tok.type === 'ident') {
        take();
        const fn = Object.prototype.hasOwnProperty.call(FUNCS, tok.name) ? FUNCS[tok.name] : null;
        if (!fn) throw new Error(`Unknown function "${tok.name}".`);
        if (peek()?.type !== 'sym' || peek().value !== '(') {
          throw new Error(`Expected "(" after ${tok.name}.`);
        }
        take();
        const arg = parseAdd();
        if (peek()?.type !== 'sym' || peek().value !== ')') {
          throw new Error(`Missing ")" for ${tok.name}(...).`);
        }
        take();
        return fn(arg);
      }
      if (tok.type === 'sym' && tok.value === '(') {
        take();
        const inner = parseAdd();
        if (peek()?.type !== 'sym' || peek().value !== ')') {
          throw new Error('Missing closing ")".');
        }
        take();
        return inner;
      }
      throw new Error(`Unexpected token "${tok.value ?? tok.name}".`);
    };

    const result = parseAdd();
    if (pos < tokens.length) throw new Error(`Unexpected trailing token "${tokens[pos].value ?? tokens[pos].name}".`);
    if (!Number.isFinite(result)) {
      return { ok: false, value: NaN, formatted: 'Error', error: 'Result is undefined or out of range.' };
    }
    const clean = Math.abs(result) < 1e-12 ? 0 : Number(result.toPrecision(12));
    return {
      ok: true,
      value: clean,
      formatted: Math.abs(clean) >= 1e9 || (clean !== 0 && Math.abs(clean) < 1e-5)
        ? clean.toExponential(6).replace(/\.?0+e/, 'e')
        : String(clean),
      error: '',
    };
  } catch (err) {
    return { ok: false, value: NaN, formatted: 'Error', error: err?.message || 'Invalid expression.' };
  }
}

export function convertBases(raw, fromBase = 10) {
  const cleaned = String(raw || '').trim().replace(/^0[xXbBoO]/, '').replace(/\s+/g, '');
  if (!cleaned) {
    return { ok: true, empty: true, dec: '', bin: '', hex: '', error: '' };
  }
  const base = Number(fromBase);
  const pattern = base === 2 ? /^[01]+$/ : base === 16 ? /^[0-9a-fA-F]+$/ : /^-?[0-9]+$/;
  if (!pattern.test(cleaned)) {
    return { ok: false, empty: false, dec: '', bin: '', hex: '', error: `Invalid base-${base} integer.` };
  }
  try {
    const val = base === 2
      ? BigInt(`0b${cleaned}`)
      : base === 16
        ? BigInt(`0x${cleaned}`)
        : BigInt(cleaned);
    const absLimit = (1n << 64n) - 1n;
    if (val > absLimit || val < -absLimit) {
      return { ok: false, empty: false, dec: '', bin: '', hex: '', error: 'Exceeds 64-bit integer range.' };
    }
    const sign = val < 0n ? '-' : '';
    const mag = val < 0n ? -val : val;
    const rawBin = mag.toString(2);
    const paddedBin = rawBin.padStart(Math.ceil(rawBin.length / 4) * 4, '0').replace(/(.{4})(?=.)/g, '$1 ');
    return {
      ok: true,
      empty: false,
      dec: val.toString(10),
      bin: `${sign}${paddedBin}`,
      hex: `${sign}0x${mag.toString(16).toUpperCase()}`,
      error: '',
    };
  } catch {
    return { ok: false, empty: false, dec: '', bin: '', hex: '', error: 'Conversion failed.' };
  }
}
