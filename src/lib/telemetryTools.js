/**
 * Pure helpers for simulated ESP32 telemetry generation and CSV export
 * (no DOM/store/MQTT imports so they run directly in Node tests).
 */

export const DEMO_TELEMETRY_TOPIC = 'esp32/demo/arm';

const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Generates a realistic 2 Hz mock ESP32 6-DOF robotic arm telemetry payload.
 */
export function generateDemoTelemetryPayload(tick = 0) {
  const t = (Number(tick) || 0) * 0.5; // 2 Hz => 0.5s per tick
  const payload = {
    temp_c: round1(38.4 + Math.sin(t * 0.25) * 1.9 + Math.cos(t * 0.9) * 0.4),
    voltage: round2(11.88 + Math.sin(t * 0.4) * 0.14 - Math.abs(Math.sin(t * 1.1)) * 0.08),
    j1: round1(Math.sin(t * 0.35) * 45),
    j2: round1(22 + Math.sin(t * 0.5 + 0.6) * 18),
    j3: round1(-30 + Math.cos(t * 0.45) * 24),
    j4: round1(Math.sin(t * 0.8 + 1.2) * 35),
    j5: round1(15 + Math.cos(t * 0.65) * 20),
    j6: round1(Math.sin(t * 1.05) * 60),
  };
  return { topic: DEMO_TELEMETRY_TOPIC, payload };
}

/**
 * Escapes a single CSV field per RFC 4180.
 */
export function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Converts recorded telemetry entries into a CSV string with unioned JSON keys.
 * Record shape: { ts, isoTime, topic, raw, parsed }
 */
export function buildTelemetryCsv(records = []) {
  const rows = Array.isArray(records) ? records : [];
  const jsonKeys = [];
  const seen = new Set();

  rows.forEach((rec) => {
    const p = rec?.parsed;
    if (p && typeof p === 'object' && !Array.isArray(p)) {
      Object.keys(p).forEach((k) => {
        if (!seen.has(k)) {
          seen.add(k);
          jsonKeys.push(k);
        }
      });
    }
  });

  const headers = ['timestamp_ms', 'iso_time', 'topic', ...jsonKeys, 'raw_payload'];
  const lines = [headers.map(csvEscape).join(',')];

  rows.forEach((rec) => {
    const ts = rec?.ts ?? '';
    const iso = rec?.isoTime || (typeof rec?.ts === 'number' && Number.isFinite(rec.ts) ? new Date(rec.ts).toISOString() : '');
    const p = rec?.parsed && typeof rec.parsed === 'object' && !Array.isArray(rec.parsed) ? rec.parsed : null;
    const cols = [
      ts,
      iso,
      rec?.topic ?? '',
      ...jsonKeys.map((k) => (p && Object.prototype.hasOwnProperty.call(p, k) ? p[k] : '')),
      rec?.raw ?? '',
    ];
    lines.push(cols.map(csvEscape).join(','));
  });

  return lines.join('\n');
}
