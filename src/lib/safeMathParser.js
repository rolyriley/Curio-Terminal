/**
 * Safe zero-eval recursive-descent math expression parser and curve sampler
 * for the Live Equation Sandbox. Never uses eval() or new Function().
 */

export const SAFE_FUNCTIONS = Object.freeze({
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  log: Math.log,
  log10: Math.log10,
  exp: Math.exp,
  min: Math.min,
  max: Math.max,
});

export const SAFE_CONSTANTS = Object.freeze({
  PI: Math.PI,
  E: Math.E,
});

const FORBIDDEN_IDENTIFIERS = new Set([
  '__proto__',
  'prototype',
  'constructor',
  'window',
  'document',
  'globalThis',
  'process',
  'eval',
  'Function',
  'require',
  'import',
]);

export const EQUATION_PRESETS = [
  {
    id: 'centripetal',
    label: 'Centripetal Force',
    expression: 'm * v^2 / r',
    dependentVar: 'F',
    independentVar: 'v',
    params: [
      { name: 'm', min: 0.5, max: 20, step: 0.5, default: 2, unit: 'kg' },
      { name: 'v', min: 0, max: 30, step: 0.5, default: 10, unit: 'm/s' },
      { name: 'r', min: 0.5, max: 20, step: 0.5, default: 5, unit: 'm' },
    ],
  },
  {
    id: 'torque',
    label: 'Arm Joint Torque',
    expression: 'F * L * ratio',
    dependentVar: 'tau',
    independentVar: 'L',
    params: [
      { name: 'F', min: 1, max: 100, step: 1, default: 25, unit: 'N' },
      { name: 'L', min: 0.05, max: 1.5, step: 0.05, default: 0.4, unit: 'm' },
      { name: 'ratio', min: 0.2, max: 5, step: 0.1, default: 1, unit: 'x' },
    ],
  },
  {
    id: 'harmonic',
    label: 'Harmonic Motion',
    expression: 'A * sin(omega * t)',
    dependentVar: 'x',
    independentVar: 't',
    params: [
      { name: 'A', min: 0.5, max: 10, step: 0.5, default: 4, unit: 'm' },
      { name: 'omega', min: 0.5, max: 10, step: 0.25, default: 2, unit: 'rad/s' },
      { name: 't', min: 0, max: 6.28, step: 0.05, default: 1.57, unit: 's' },
    ],
  },
];

function tokenize(input) {
  const src = String(input ?? '').trim();
  if (!src) throw new Error('Expression is empty.');
  if (src.length > 256) throw new Error('Expression is too long.');

  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let raw = '';
      let seenDot = false;
      while (i < src.length && (/[0-9]/.test(src[i]) || (src[i] === '.' && !seenDot))) {
        if (src[i] === '.') seenDot = true;
        raw += src[i];
        i += 1;
      }
      if (i < src.length && (src[i] === 'e' || src[i] === 'E')) {
        const expStart = i;
        let expPart = src[i];
        i += 1;
        if (i < src.length && (src[i] === '+' || src[i] === '-')) {
          expPart += src[i];
          i += 1;
        }
        let hasDigits = false;
        while (i < src.length && /[0-9]/.test(src[i])) {
          expPart += src[i];
          i += 1;
          hasDigits = true;
        }
        if (!hasDigits) {
          i = expStart;
        } else {
          raw += expPart;
        }
      }
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new Error(`Invalid number: ${raw}`);
      tokens.push({ type: 'num', value });
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let name = '';
      while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) {
        name += src[i];
        i += 1;
      }
      if (FORBIDDEN_IDENTIFIERS.has(name)) {
        throw new Error(`Disallowed identifier: ${name}`);
      }
      tokens.push({ type: 'ident', name });
      continue;
    }

    if ('+-*/^(),'.includes(ch)) {
      tokens.push({ type: 'sym', value: ch });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character: "${ch}"`);
  }

  return tokens;
}

export function compileSafeExpression(expression) {
  try {
    const tokens = tokenize(expression);
    let pos = 0;
    const variables = new Set();

    const peek = () => tokens[pos] || null;
    const consume = () => tokens[pos++];

    const parseExpression = () => parseAdditive();

    const parseAdditive = () => {
      let node = parseMultiplicative();
      while (peek()?.type === 'sym' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = parseMultiplicative();
        node = { type: 'binary', op, left: node, right };
      }
      return node;
    };

    const parseMultiplicative = () => {
      let node = parseUnary();
      while (peek()?.type === 'sym' && (peek().value === '*' || peek().value === '/')) {
        const op = consume().value;
        const right = parseUnary();
        node = { type: 'binary', op, left: node, right };
      }
      return node;
    };

    const parseUnary = () => {
      if (peek()?.type === 'sym' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        return { type: 'unary', op, arg: parseUnary() };
      }
      return parsePower();
    };

    // Right-associative power: 2^3^2 => 2^(3^2)
    const parsePower = () => {
      let node = parsePrimary();
      if (peek()?.type === 'sym' && peek().value === '^') {
        consume();
        const right = parseUnary();
        node = { type: 'binary', op: '^', left: node, right };
      }
      return node;
    };

    const parsePrimary = () => {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of expression.');

      if (tok.type === 'num') {
        consume();
        return { type: 'num', value: tok.value };
      }

      if (tok.type === 'ident') {
        consume();
        if (peek()?.type === 'sym' && peek().value === '(') {
          if (!Object.prototype.hasOwnProperty.call(SAFE_FUNCTIONS, tok.name)) {
            throw new Error(`Unsupported function: ${tok.name}`);
          }
          consume(); // '('
          const args = [];
          if (!(peek()?.type === 'sym' && peek().value === ')')) {
            args.push(parseExpression());
            while (peek()?.type === 'sym' && peek().value === ',') {
              consume();
              args.push(parseExpression());
            }
          }
          if (!(peek()?.type === 'sym' && peek().value === ')')) {
            throw new Error(`Missing closing parenthesis in ${tok.name}(...)`);
          }
          consume(); // ')'
          return { type: 'call', name: tok.name, args };
        }
        if (Object.prototype.hasOwnProperty.call(SAFE_CONSTANTS, tok.name)) {
          return { type: 'num', value: SAFE_CONSTANTS[tok.name] };
        }
        variables.add(tok.name);
        return { type: 'var', name: tok.name };
      }

      if (tok.type === 'sym' && tok.value === '(') {
        consume();
        const inner = parseExpression();
        if (!(peek()?.type === 'sym' && peek().value === ')')) {
          throw new Error('Missing closing parenthesis.');
        }
        consume();
        return inner;
      }

      throw new Error(`Unexpected token: ${tok.value ?? tok.name}`);
    };

    const ast = parseExpression();
    if (pos < tokens.length) {
      throw new Error(`Unexpected trailing token: ${tokens[pos].value ?? tokens[pos].name}`);
    }
    return { ok: true, ast, variables: Array.from(variables), error: '' };
  } catch (err) {
    return { ok: false, ast: null, variables: [], error: err?.message || 'Invalid expression.' };
  }
}

function evalAst(node, scope) {
  if (!node) return NaN;
  if (node.type === 'num') return node.value;
  if (node.type === 'var') {
    if (FORBIDDEN_IDENTIFIERS.has(node.name)) return NaN;
    if (!scope || !Object.prototype.hasOwnProperty.call(scope, node.name)) return NaN;
    const v = Number(scope[node.name]);
    return Number.isFinite(v) ? v : NaN;
  }
  if (node.type === 'unary') {
    const v = evalAst(node.arg, scope);
    return node.op === '-' ? -v : v;
  }
  if (node.type === 'binary') {
    const l = evalAst(node.left, scope);
    const r = evalAst(node.right, scope);
    if (node.op === '+') return l + r;
    if (node.op === '-') return l - r;
    if (node.op === '*') return l * r;
    if (node.op === '/') return r === 0 ? NaN : l / r;
    if (node.op === '^') return Math.pow(l, r);
    return NaN;
  }
  if (node.type === 'call') {
    if (!Object.prototype.hasOwnProperty.call(SAFE_FUNCTIONS, node.name)) return NaN;
    const fn = SAFE_FUNCTIONS[node.name];
    const args = node.args.map((a) => evalAst(a, scope));
    if (args.some((a) => !Number.isFinite(a))) return NaN;
    return fn(...args);
  }
  return NaN;
}

export function evaluateSafeExpression(exprOrAst, scope = {}) {
  const ast = typeof exprOrAst === 'string'
    ? (() => {
      const compiled = compileSafeExpression(exprOrAst);
      return compiled.ok ? compiled.ast : null;
    })()
    : exprOrAst;
  if (!ast) return NaN;
  const val = evalAst(ast, scope);
  return Number.isFinite(val) ? val : NaN;
}

export function normalizeEquationConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const expression = String(raw.expression || '').trim();
  if (!expression) return null;
  const dependentVar = String(raw.dependentVar || 'y').trim().slice(0, 24) || 'y';
  const params = Array.isArray(raw.params)
    ? raw.params
      .map((p) => {
        if (!p || typeof p !== 'object') return null;
        const name = String(p.name || '').trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20);
        if (!name || FORBIDDEN_IDENTIFIERS.has(name)) return null;
        const min = Number.isFinite(Number(p.min)) ? Number(p.min) : 0;
        const rawMax = Number.isFinite(Number(p.max)) ? Number(p.max) : min + 10;
        const max = rawMax > min ? rawMax : min + 1;
        const rawStep = Number(p.step);
        const step = Number.isFinite(rawStep) && rawStep > 0 ? rawStep : (max - min) / 100;
        const rawDefault = Number(p.default);
        const defVal = Number.isFinite(rawDefault)
          ? Math.max(min, Math.min(max, rawDefault))
          : min + (max - min) / 2;
        return {
          name,
          min,
          max,
          step: Math.round(step * 10000) / 10000,
          default: Math.round(defVal * 10000) / 10000,
          unit: String(p.unit || '').trim().slice(0, 16),
        };
      })
      .filter(Boolean)
    : [];

  const rawIndep = String(raw.independentVar || '').trim();
  const independentVar = rawIndep && params.some((p) => p.name === rawIndep)
    ? rawIndep
    : (params[0]?.name || rawIndep || 'x');

  return {
    expression: expression.slice(0, 256),
    dependentVar,
    independentVar,
    params,
  };
}

export function sampleEquationCurve(equationConfig, paramValues = {}, points = 80) {
  const cfg = normalizeEquationConfig(equationConfig);
  if (!cfg) return { samples: [], yMin: 0, yMax: 1, currentX: 0, currentY: NaN, error: 'Missing equation config.' };
  const compiled = compileSafeExpression(cfg.expression);
  if (!compiled.ok) {
    return { samples: [], yMin: 0, yMax: 1, currentX: 0, currentY: NaN, error: compiled.error };
  }

  const scope = {};
  for (const p of cfg.params) {
    const v = Number(paramValues?.[p.name]);
    scope[p.name] = Number.isFinite(v) ? v : p.default;
  }

  const xParam = cfg.params.find((p) => p.name === cfg.independentVar) || cfg.params[0];
  const xMin = xParam ? xParam.min : 0;
  const xMax = xParam ? xParam.max : 10;
  const currentX = xParam ? scope[xParam.name] : 0;
  const currentY = evaluateSafeExpression(compiled.ast, scope);

  const count = Math.max(8, Math.min(200, Math.floor(points) || 80));
  const samples = [];
  let yMin = Infinity;
  let yMax = -Infinity;

  for (let i = 0; i <= count; i += 1) {
    const x = xMin + (i / count) * (xMax - xMin);
    const localScope = xParam ? { ...scope, [xParam.name]: x } : scope;
    const y = evaluateSafeExpression(compiled.ast, localScope);
    if (Number.isFinite(y)) {
      samples.push({ x, y });
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
    } else {
      samples.push({ x, y: null });
    }
  }

  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
    yMin = 0;
    yMax = 1;
  } else if (Math.abs(yMax - yMin) < 1e-9) {
    yMin -= 1;
    yMax += 1;
  }

  return { samples, xMin, xMax, yMin, yMax, currentX, currentY, error: '' };
}
