/**
 * Pure stroke stack and rendering helpers for the Pen-Tablet Scratchpad.
 * Kept DOM-free so unit tests can verify undo/clear/ink logic directly.
 */
export const SKETCH_BG = '#0b0d17';
export const SKETCH_COLORS = [
  { id: 'white', label: 'White', hex: '#f8fafc' },
  { id: 'cyan', label: 'Cyan', hex: '#22d3ee' },
  { id: 'amber', label: 'Amber', hex: '#fbbf24' },
];

export function computeStrokeWidth(tool, pressure = 0.5) {
  const p = Math.max(0.1, Math.min(1, Number(pressure) || 0.5));
  if (tool === 'eraser') return 14 + p * 10;
  return 1.5 + p * 3;
}

export function pushStroke(strokes, stroke) {
  if (!stroke || !Array.isArray(stroke.points) || stroke.points.length === 0) {
    return Array.isArray(strokes) ? strokes : [];
  }
  const base = Array.isArray(strokes) ? strokes : [];
  return [...base, stroke];
}

export function undoStroke(strokes) {
  if (!Array.isArray(strokes) || strokes.length === 0) return [];
  return strokes.slice(0, -1);
}

export function clearStrokes() {
  return [];
}

export function hasVisibleInk(strokes) {
  if (!Array.isArray(strokes)) return false;
  return strokes.some((s) => s && s.tool !== 'eraser' && Array.isArray(s.points) && s.points.length > 0);
}

export function renderStrokesToCtx(ctx, strokes, width, height, { bg = SKETCH_BG } = {}) {
  if (!ctx) return;
  ctx.save();
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  for (const stroke of Array.isArray(strokes) ? strokes : []) {
    const pts = Array.isArray(stroke?.points) ? stroke.points : [];
    if (pts.length === 0) continue;
    ctx.strokeStyle = stroke.tool === 'eraser' ? bg : (stroke.color || SKETCH_COLORS[0].hex);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pts.length === 1) {
      const p0 = pts[0];
      const w = computeStrokeWidth(stroke.tool, p0.pressure);
      ctx.beginPath();
      ctx.arc(p0.x * width, p0.y * height, w / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1];
      const b = pts[i];
      ctx.lineWidth = computeStrokeWidth(stroke.tool, b.pressure);
      ctx.beginPath();
      ctx.moveTo(a.x * width, a.y * height);
      ctx.lineTo(b.x * width, b.y * height);
      ctx.stroke();
    }
  }
  ctx.restore();
}
