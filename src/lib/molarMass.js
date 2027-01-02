/**
 * Zero-eval recursive-descent chemical formula molar mass parser.
 * Supports nested (), [], hydrates (., ·, •, *), e.g. CuSO4.5H2O, Ca(NO3)2, [Cu(NH3)4]SO4.
 */
import { ELEMENT_BY_SYMBOL } from './periodicTableData.js';

function mergeCounts(target, source, factor = 1) {
  for (const [sym, count] of Object.entries(source)) {
    target[sym] = (target[sym] || 0) + count * factor;
  }
}

export function calculateMolarMass(rawFormula) {
  const formula = String(rawFormula || '').replace(/\s+/g, '');
  if (!formula) {
    return { ok: false, formula: '', molarMass: 0, elements: [], error: 'Enter a chemical formula (e.g. CuSO4.5H2O).' };
  }
  if (formula.length > 160) {
    return { ok: false, formula, molarMass: 0, elements: [], error: 'Formula is too long.' };
  }

  let i = 0;

  const readNumber = () => {
    let digits = '';
    while (i < formula.length && formula[i] >= '0' && formula[i] <= '9') {
      digits += formula[i];
      i += 1;
    }
    if (!digits) return null;
    const val = Number(digits);
    if (!Number.isFinite(val) || val <= 0 || val > 10000) {
      throw new Error(`Invalid multiplier: ${digits}`);
    }
    return val;
  };

  const parseSegment = (stopChar = null) => {
    const counts = {};
    let parsedAny = false;
    while (i < formula.length) {
      const ch = formula[i];
      if (stopChar && ch === stopChar) return counts;
      if ('.·•*'.includes(ch)) {
        if (stopChar) throw new Error(`Unexpected hydrate separator "${ch}" inside brackets.`);
        return counts;
      }
      if (ch === '(' || ch === '[') {
        const close = ch === '(' ? ')' : ']';
        i += 1;
        const inner = parseSegment(close);
        if (formula[i] !== close) throw new Error(`Missing closing "${close}".`);
        i += 1;
        const mult = readNumber() ?? 1;
        if (Object.keys(inner).length === 0) throw new Error(`Empty group "${ch}${close}".`);
        mergeCounts(counts, inner, mult);
        parsedAny = true;
        continue;
      }
      if (ch === ')' || ch === ']') {
        throw new Error(`Unexpected closing "${ch}".`);
      }
      if (ch >= 'A' && ch <= 'Z') {
        let sym = ch;
        i += 1;
        if (i < formula.length && formula[i] >= 'a' && formula[i] <= 'z') {
          sym += formula[i];
          i += 1;
        }
        if (!ELEMENT_BY_SYMBOL[sym]) {
          throw new Error(`Unknown element symbol "${sym}".`);
        }
        const mult = readNumber() ?? 1;
        counts[sym] = (counts[sym] || 0) + mult;
        parsedAny = true;
        continue;
      }
      throw new Error(`Unexpected character "${ch}" at position ${i + 1}.`);
    }
    if (!parsedAny) throw new Error('Formula segment is empty.');
    return counts;
  };

  try {
    const totalCounts = {};
    let segmentIndex = 0;
    while (i < formula.length) {
      if (segmentIndex > 0) {
        if (!'.·•*'.includes(formula[i])) {
          throw new Error(`Expected hydrate separator before "${formula[i]}".`);
        }
        i += 1;
        if (i >= formula.length) throw new Error('Trailing hydrate separator.');
      }
      const coeff = readNumber() ?? 1;
      const segCounts = parseSegment(null);
      mergeCounts(totalCounts, segCounts, coeff);
      segmentIndex += 1;
    }

    let molarMass = 0;
    const rawEntries = Object.entries(totalCounts).map(([symbol, count]) => {
      const el = ELEMENT_BY_SYMBOL[symbol];
      const contribution = el.mass * count;
      molarMass += contribution;
      return {
        symbol,
        name: el.name,
        atomicMass: el.mass,
        count,
        contribution,
      };
    });

    const elements = rawEntries
      .map((item) => ({
        ...item,
        contribution: Math.round(item.contribution * 1000) / 1000,
        percent: molarMass > 0 ? Math.round((item.contribution / molarMass) * 10000) / 100 : 0,
      }))
      .sort((a, b) => b.percent - a.percent);

    return {
      ok: true,
      formula,
      molarMass: Math.round(molarMass * 1000) / 1000,
      elements,
      error: '',
    };
  } catch (err) {
    return {
      ok: false,
      formula,
      molarMass: 0,
      elements: [],
      error: err?.message || 'Invalid chemical formula.',
    };
  }
}
