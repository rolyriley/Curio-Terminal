/**
 * Zero-token client-side unit, significant-figure, sign, and order-of-magnitude
 * pre-linter for Repair cold-recall answers (pure module, no DOM/store imports).
 */

const UNIT_PATTERN_SPECS = [
  { canonical: 'm/s^2', dim: 'accel', factor: 1, aliases: [/m\s*\/\s*s\^?2/g, /m\s*s\s*\^?\s*-2/g, /m\s*s⁻²/g, /m\/s²/g] },
  { canonical: 'm/s', dim: 'speed', factor: 1, aliases: [/m\s*\/\s*s(?!\^?2|²)/g, /m\s*s\s*\^?\s*-1/g, /m\s*s⁻¹/g] },
  { canonical: 'km/h', dim: 'speed', factor: 1 / 3.6, aliases: [/km\s*\/\s*h/g, /km\s*h\s*\^?\s*-1/g] },
  { canonical: 'N m', dim: 'torque', factor: 1, aliases: [/\bN\s*[·.\s]\s*m\b/g, /\bNm\b/g] },
  { canonical: 'MHz', dim: 'freq', factor: 1e6, aliases: [/\bMHz\b/g] },
  { canonical: 'kHz', dim: 'freq', factor: 1e3, aliases: [/\bkHz\b/g] },
  { canonical: 'Hz', dim: 'freq', factor: 1, aliases: [/\bHz\b/g] },
  { canonical: 'kPa', dim: 'pressure', factor: 1e3, aliases: [/\bkPa\b/g] },
  { canonical: 'Pa', dim: 'pressure', factor: 1, aliases: [/\bPa\b/g] },
  { canonical: 'kJ', dim: 'energy', factor: 1e3, aliases: [/\bkJ\b/g] },
  { canonical: 'MJ', dim: 'energy', factor: 1e6, aliases: [/\bMJ\b/g] },
  { canonical: 'J', dim: 'energy', factor: 1, aliases: [/\bJ\b/g] },
  { canonical: 'kW', dim: 'power', factor: 1e3, aliases: [/\bkW\b/g] },
  { canonical: 'mW', dim: 'power', factor: 1e-3, aliases: [/\bmW\b/g] },
  { canonical: 'W', dim: 'power', factor: 1, aliases: [/\bW\b/g] },
  { canonical: 'kV', dim: 'voltage', factor: 1e3, aliases: [/\bkV\b/g] },
  { canonical: 'mV', dim: 'voltage', factor: 1e-3, aliases: [/\bmV\b/g] },
  { canonical: 'V', dim: 'voltage', factor: 1, aliases: [/\bV\b/g] },
  { canonical: 'mA', dim: 'current', factor: 1e-3, aliases: [/\bmA\b/g] },
  { canonical: 'A', dim: 'current', factor: 1, aliases: [/\bA\b/g] },
  { canonical: 'kΩ', dim: 'resistance', factor: 1e3, aliases: [/\bk(?:Ω|ohm)s?\b/gi] },
  { canonical: 'Ω', dim: 'resistance', factor: 1, aliases: [/(?:Ω|\bohms?\b)/gi] },
  { canonical: 'kN', dim: 'force', factor: 1e3, aliases: [/\bkN\b/g] },
  { canonical: 'N', dim: 'force', factor: 1, aliases: [/\bN\b/g] },
  { canonical: 'kg', dim: 'mass', factor: 1, aliases: [/\bkg\b/g] },
  { canonical: 'g', dim: 'mass', factor: 1e-3, aliases: [/\bg\b/g] },
  { canonical: 'km', dim: 'length', factor: 1e3, aliases: [/\bkm\b/g] },
  { canonical: 'cm', dim: 'length', factor: 1e-2, aliases: [/\bcm\b/g] },
  { canonical: 'mm', dim: 'length', factor: 1e-3, aliases: [/\bmm\b/g] },
  { canonical: 'm', dim: 'length', factor: 1, aliases: [/(?<=\d|\s)m\b/g] },
  { canonical: 'ms', dim: 'time', factor: 1e-3, aliases: [/\bms\b/g] },
  { canonical: 's', dim: 'time', factor: 1, aliases: [/(?<=\d|\s)s\b/g] },
  { canonical: 'rad', dim: 'angle', factor: 1, aliases: [/\brad\b/g] },
  { canonical: '°C', dim: 'temp', factor: 1, aliases: [/°C/g] },
  { canonical: 'K', dim: 'temp', factor: 1, aliases: [/(?<=\d|\s)K\b/g] },
  { canonical: 'mol', dim: 'amount', factor: 1, aliases: [/\bmol\b/g] },
  { canonical: 'C', dim: 'charge', factor: 1, aliases: [/(?<=\d|\s)C\b/g] },
  { canonical: 'T', dim: 'bfield', factor: 1, aliases: [/(?<=\d|\s)T\b/g] },
];

const CASE_SENSITIVE_SINGLE_UNITS = [
  { lower: 'n', canonical: 'N' },
  { lower: 'hz', canonical: 'Hz' },
  { lower: 'pa', canonical: 'Pa' },
  { lower: 'kj', canonical: 'kJ' },
  { lower: 'ma', canonical: 'mA' },
  { lower: 'kv', canonical: 'kV' },
  { lower: 'mhz', canonical: 'MHz' },
  { lower: 'khz', canonical: 'kHz' },
  { lower: 'j', canonical: 'J' },
  { lower: 'w', canonical: 'W' },
  { lower: 'v', canonical: 'V' },
  { lower: 'a', canonical: 'A' },
];

function stripLatexWrappers(text) {
  return String(text || '')
    .replace(/\\text\{([^}]*)\}/g, ' $1 ')
    .replace(/\\mathrm\{([^}]*)\}/g, ' $1 ')
    .replace(/\\Omega/g, 'Ω')
    .replace(/\$/g, ' ');
}

export function extractUnitsFromText(text) {
  let working = stripLatexWrappers(text);
  const found = [];
  const seen = new Set();

  for (const spec of UNIT_PATTERN_SPECS) {
    for (const re of spec.aliases) {
      re.lastIndex = 0;
      const match = re.exec(working);
      if (match) {
        if (!seen.has(spec.canonical)) {
          seen.add(spec.canonical);
          found.push({
            canonical: spec.canonical,
            dim: spec.dim,
            factor: spec.factor,
            raw: match[0].trim(),
          });
        }
        working = working.replace(re, ' ');
      }
    }
  }
  return found;
}

export function countSigFigs(rawNumStr) {
  let s = String(rawNumStr || '').trim().replace(/^[+-]/, '');
  const expIdx = s.search(/[eE]/);
  if (expIdx >= 0) s = s.slice(0, expIdx);
  if (!/[0-9]/.test(s)) return 0;

  const hasDecimal = s.includes('.');
  s = s.replace(/^0+/, '');
  if (!s || s === '.') return 1;
  if (hasDecimal) {
    if (s.startsWith('.')) {
      s = s.slice(1).replace(/^0+/, '');
      return Math.max(1, s.length);
    }
    return s.replace('.', '').length;
  }
  s = s.replace(/0+$/, '');
  return Math.max(1, s.length);
}

export function extractNumbers(text) {
  const cleaned = stripLatexWrappers(text);
  const re = /(^|[^\w^])([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=$|[^\w.])/g;
  const out = [];
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    const raw = m[2];
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    // Skip tiny lone exponent artifacts right after '^'
    out.push({
      raw,
      value,
      sigFigs: countSigFigs(raw),
    });
  }
  return out;
}

export function lintRecallAnswer(answerText, examSpecText) {
  const answer = String(answerText || '').trim();
  const spec = String(examSpecText || '').trim();
  if (!answer || !spec) {
    return { warnings: [], extractedSpecUnits: [], extractedAnswerNumbers: [] };
  }

  const warnings = [];
  const pushWarn = (code, label, detail) => {
    if (!warnings.some((w) => w.code === code && w.detail === detail)) {
      warnings.push({ code, severity: 'warn', label, detail });
    }
  };

  const specUnits = extractUnitsFromText(spec);
  const answerUnits = extractUnitsFromText(answer);
  const specNumbers = extractNumbers(spec);
  const answerNumbers = extractNumbers(answer);

  // 1) Unit checks
  if (specUnits.length > 0 && answerNumbers.length > 0 && answerUnits.length === 0) {
    const lowerAnswer = stripLatexWrappers(answer);
    const caseHit = CASE_SENSITIVE_SINGLE_UNITS.find((u) => {
      if (!specUnits.some((s) => s.canonical === u.canonical)) return false;
      const re = new RegExp(`\\d\\s*${u.lower}\\b`);
      return re.test(lowerAnswer);
    });
    if (caseHit) {
      pushWarn(
        'UNIT_FORMAT',
        `Unit case: use "${caseHit.canonical}"`,
        `Expected "${caseHit.canonical}" capitalization rather than "${caseHit.lower}".`,
      );
    } else {
      pushWarn(
        'MISSING_UNIT',
        `Missing SI unit (${specUnits[0].canonical})`,
        `Spec includes ${specUnits.map((u) => u.canonical).join(', ')} — verify your units.`,
      );
    }
  } else if (specUnits.length > 0 && answerUnits.length > 0) {
    for (const su of specUnits) {
      const sameExact = answerUnits.find((au) => au.canonical === su.canonical);
      if (sameExact) {
        if (
          (su.canonical === 'm/s' || su.canonical === 'm/s^2')
          && sameExact.raw.replace(/\s+/g, '') !== su.raw.replace(/\s+/g, '')
        ) {
          pushWarn(
            'UNIT_FORMAT',
            `Unit notation: ${sameExact.raw} vs ${su.raw}`,
            `Equivalent units, but spec writes "${su.raw}".`,
          );
        }
        continue;
      }
      const sameDim = answerUnits.find((au) => au.dim === su.dim && au.canonical !== su.canonical);
      if (sameDim) {
        pushWarn(
          'PREFIX_SLIP',
          `Prefix mismatch: ${sameDim.canonical} vs ${su.canonical}`,
          `Answer uses ${sameDim.canonical} where spec uses ${su.canonical}.`,
        );
      }
    }
  }

  // 2) Numeric checks (sign slip, order of magnitude, significant figures)
  const usedSpecNums = specNumbers.filter((n) => Math.abs(n.value) > 0);
  if (usedSpecNums.length > 0 && answerNumbers.length > 0) {
    for (const ans of answerNumbers) {
      if (ans.value === 0) continue;
      for (const sp of usedSpecNums) {
        const absAns = Math.abs(ans.value);
        const absSp = Math.abs(sp.value);
        const relDiff = Math.abs(absAns - absSp) / Math.max(absSp, 1e-12);

        // Sign slip: same magnitude, opposite sign
        if (relDiff <= 0.05 && Math.sign(ans.value) !== Math.sign(sp.value)) {
          pushWarn(
            'SIGN_SLIP',
            `Sign slip? (${ans.raw} vs ${sp.raw})`,
            `Check whether the result should be ${sp.value < 0 ? 'negative' : 'positive'}.`,
          );
          break;
        }

        // Order of magnitude: differs by 10^k (|k| >= 1)
        const ratio = absAns / absSp;
        if (ratio > 0 && Number.isFinite(ratio)) {
          const log10 = Math.log10(ratio);
          const k = Math.round(log10);
          if (Math.abs(k) >= 1 && Math.abs(k) <= 12 && Math.abs(log10 - k) <= 0.025) {
            pushWarn(
              'ORDER_OF_MAGNITUDE',
              `10^${k} magnitude slip?`,
              `${ans.raw} differs from ${sp.raw} by a factor of 10^${k}.`,
            );
            break;
          }
        }

        // Sig-fig mismatch when roughly matching magnitude and decimal/scientific spec exists
        if (
          relDiff <= 0.05
          && Math.sign(ans.value) === Math.sign(sp.value)
          && (sp.raw.includes('.') || /[eE]/.test(sp.raw))
          && ans.sigFigs !== sp.sigFigs
        ) {
          pushWarn(
            'SIG_FIG_MISMATCH',
            `Sig figs: ${ans.sigFigs} vs ${sp.sigFigs} sf`,
            `Your "${ans.raw}" has ${ans.sigFigs} sf; spec "${sp.raw}" has ${sp.sigFigs} sf.`,
          );
          break;
        }
      }
    }
  }

  return {
    warnings,
    extractedSpecUnits: specUnits.map((u) => u.canonical),
    extractedAnswerNumbers: answerNumbers,
  };
}
