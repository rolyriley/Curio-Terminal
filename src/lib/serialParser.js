/**
 * Pure parser for Web Serial plotter telemetry lines (`key:val,k2:v2`, `key=val k2=v2`, or JSON)
 * plus CSV log builder.
 */

export function parseSerialPlotterLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line) return null;

  // 1. JSON object line
  if (line.startsWith('{') && line.endsWith('}')) {
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const values = {};
        for (const [k, v] of Object.entries(obj)) {
          const num = Number(v);
          if (Number.isFinite(num)) values[String(k)] = num;
        }
        return Object.keys(values).length > 0 ? values : null;
      }
    } catch {
      /* fall through to key:val parsing */
    }
  }

  // 2. key:val or key=val pairs separated by commas, tabs, or whitespace
  const values = {};
  const pairRe = /([a-zA-Z_][a-zA-Z0-9_.-]*)\s*[:=]\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let match = pairRe.exec(line);
  while (match !== null) {
    const num = Number(match[2]);
    if (Number.isFinite(num)) values[match[1]] = num;
    match = pairRe.exec(line);
  }
  return Object.keys(values).length > 0 ? values : null;
}

export function buildSerialCsv(rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  const keySet = new Set();
  list.forEach((r) => {
    if (r?.values && typeof r.values === 'object') {
      Object.keys(r.values).forEach((k) => keySet.add(k));
    }
  });
  const keys = Array.from(keySet);
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['timestamp', 'raw', ...keys].join(',');
  const lines = list.map((r) => {
    const vals = keys.map((k) => (r.values && r.values[k] !== undefined ? r.values[k] : ''));
    return [esc(r.ts || ''), esc(r.raw || ''), ...vals].join(',');
  });
  return [header, ...lines].join('\n');
}
