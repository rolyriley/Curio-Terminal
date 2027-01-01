/**
 * Telemetry Replay Scrubber ("Black Box" Mode) CSV parser & sample generator.
 * Pure module (zero DOM/store imports so it runs directly in Node tests).
 */
import { buildTelemetryCsv, generateDemoTelemetryPayload } from './telemetryTools.js';

export function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

const toNum = (v) => {
  const n = Number(v);
  return v !== '' && v !== null && v !== undefined && Number.isFinite(n) ? n : null;
};

export function parseTelemetryCsv(csvText) {
  const cleaned = String(csvText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return { frames: [], columns: [], durationSec: 0, error: 'CSV file is empty.' };
  const lines = cleaned.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { frames: [], columns: [], durationSec: 0, error: 'CSV requires a header row and at least one data row.' };

  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const frames = [];
  let firstTs = null;

  for (let i = 1; i < lines.length; i += 1) {
    const vals = parseCsvLine(lines[i]);
    const row = {};
    headers.forEach((h, idx) => { row[h] = vals[idx] ?? ''; });

    let parsedRaw = null;
    if (row.raw_payload) {
      try {
        const p = JSON.parse(row.raw_payload);
        if (p && typeof p === 'object' && !Array.isArray(p)) parsedRaw = p;
      } catch {
        /* ignore non-json raw payload */
      }
    }

    const pickNum = (key) => {
      const fromCol = toNum(row[key]);
      if (fromCol !== null) return fromCol;
      if (parsedRaw && Object.prototype.hasOwnProperty.call(parsedRaw, key)) return toNum(parsedRaw[key]);
      return null;
    };

    const tsCol = toNum(row.timestamp_ms ?? row.ts ?? row.time_ms);
    const ts = tsCol !== null
      ? tsCol
      : (row.iso_time && !Number.isNaN(Date.parse(row.iso_time)) ? Date.parse(row.iso_time) : (i - 1) * 500);
    if (firstTs === null) firstTs = ts;

    const joints = {};
    ['j1', 'j2', 'j3', 'j4', 'j5', 'j6'].forEach((jk) => {
      const v = pickNum(jk);
      if (v !== null) joints[jk] = v;
    });

    const temp_c = pickNum('temp_c') ?? pickNum('temp');
    const voltage = pickNum('voltage') ?? pickNum('vbus');
    const current = pickNum('current') ?? pickNum('amps') ?? pickNum('current_a');

    frames.push({
      idx: frames.length,
      ts,
      isoTime: row.iso_time || new Date(ts).toISOString(),
      relSec: Math.round(((ts - firstTs) / 1000) * 100) / 100,
      topic: row.topic || 'replay/telemetry',
      joints,
      temp_c,
      voltage,
      current,
    });
  }

  const durationSec = frames.length > 1 ? Math.max(0, frames[frames.length - 1].relSec) : 0;
  return { frames, columns: headers, durationSec, error: '' };
}

export function generateSampleBlackBoxCsv(frameCount = 48) {
  const baseTs = Date.now() - frameCount * 500;
  const rows = [];
  for (let i = 0; i < frameCount; i += 1) {
    const sample = generateDemoTelemetryPayload(i);
    const payload = {
      ...sample.payload,
      current: Math.round((0.85 + Math.abs(Math.sin(i * 0.35)) * 1.4) * 100) / 100,
    };
    const ts = baseTs + i * 500;
    rows.push({
      ts,
      isoTime: new Date(ts).toISOString(),
      topic: sample.topic,
      parsed: payload,
      raw: JSON.stringify(payload),
    });
  }
  return buildTelemetryCsv(rows);
}
