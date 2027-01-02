/**
 * Pure stroke stack, background grid, shape-snapping, and quadratic Bézier
 * rendering helpers for Scratchpad Pro. Kept DOM-free for Node tests.
 *
 * NOTE: SKETCH_COLORS stays length 3 for backwards compatibility with v2 tests.
 * Use SKETCH_PALETTE for the expanded pro color picker.
 */
export const SKETCH_BG = '#0b0d17';
export const SKETCH_COLORS = [
  { id: 'white', label: 'White', hex: '#f8fafc' },
  { id: 'cyan', label: 'Cyan', hex: '#22d3ee' },
  { id: 'amber', label: 'Amber', hex: '#fbbf24' },
];

export const SKETCH_PALETTE = [
  ...SKETCH_COLORS,
  { id: 'violet', label: 'Violet', hex: '#a78bfa' },
  { id: 'emerald', label: 'Emerald', hex: '#34d399' },
  { id: 'rose', label: 'Rose', hex: '#fb7185' },
];

export const SKETCH_BACKGROUNDS = [
  { id: 'blank', label: 'Dark Blank' },
  { id: 'dot', label: 'Dot Grid' },
  { id: 'graph', label: 'Graph X/Y' },
  { id: 'iso', label: 'Isometric' },
];

export const SKETCH_TOOLS = [
  { id: 'pen', label: 'Pen' },
  { id: 'eraser', label: 'Eraser' },
  { id: 'line', label: 'Line' },
  { id: 'arrow', label: 'Arrow' },
  { id: 'axes', label: 'Axes' },
  { id: 'rect', label: 'Rect' },
  { id: 'circle', label: 'Circle' },
  { id: 'hex', label: 'Hex' },
];

export const SKETCH_TO_LATEX_PROMPT = [
  'Transcribe the handwritten math, equations, chemical formula, or notation in this sketch into clean, exact KaTeX/LaTeX.',
  'Output ONLY:',
  '1) The raw LaTeX inside a single ```latex code block ready to copy into an Exam Spec.',
  '2) A single rendered preview line below it.',
  'If anything is ambiguous, briefly note it in 1 short line.',
].join('\n');

export function computeStrokeWidth(tool, pressure = 0.5) {
  const p = Math.max(0.1, Math.min(1, Number(pressure) || 0.5));
  if (tool === 'eraser') return 14 + p * 10;
  return 1.5 + p * 3;
}

export function pushStroke(strokes, stroke) {
  if (!stroke) return Array.isArray(strokes) ? strokes : [];
  const hasPts = Array.isArray(stroke.points) && stroke.points.length > 0;
  const hasShape = Boolean(stroke.kind && stroke.start && stroke.end);
  if (!hasPts && !hasShape) return Array.isArray(strokes) ? strokes : [];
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
  return strokes.some((s) => {
    if (!s || s.tool === 'eraser') return false;
    if (s.kind && s.start && s.end) return true;
    return Array.isArray(s.points) && s.points.length > 0;
  });
}

export function snapEndpointAngle(start, end, stepDeg = 15) {
  const dx = (end.x ?? 0) - (start.x ?? 0);
  const dy = (end.y ?? 0) - (start.y ?? 0);
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return { x: end.x, y: end.y };
  const angle = Math.atan2(dy, dx);
  const step = (stepDeg * Math.PI) / 180;
  const snapped = Math.round(angle / step) * step;
  return {
    x: start.x + Math.cos(snapped) * dist,
    y: start.y + Math.sin(snapped) * dist,
  };
}

export function snapStrokeToShape(startPt, endPt, tool = 'pen', shiftHeld = false) {
  const start = { x: Number(startPt?.x) || 0, y: Number(startPt?.y) || 0 };
  const rawEnd = { x: Number(endPt?.x) || 0, y: Number(endPt?.y) || 0 };
  const end = shiftHeld && (tool === 'pen' || tool === 'line' || tool === 'arrow')
    ? snapEndpointAngle(start, rawEnd, 15)
    : rawEnd;
  const kind = tool === 'pen' && shiftHeld ? 'line' : tool;
  return { kind, start, end };
}

function drawBackground(ctx, width, height, backgroundType = 'blank', bg = SKETCH_BG) {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (backgroundType === 'dot') {
    const step = 24;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
    for (let x = step; x < width; x += step) {
      for (let y = step; y < height; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (backgroundType === 'graph') {
    const step = 24;
    ctx.strokeStyle = 'rgba(139, 92, 246, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = 0; y <= height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    // Principal X/Y axes
    const cx = Math.round(width / 2) + 0.5;
    const cy = Math.round(height / 2) + 0.5;
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(width, cy);
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, height);
    ctx.stroke();
    return;
  }

  if (backgroundType === 'iso') {
    const step = 28;
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    const slope = Math.tan(Math.PI / 6); // 30°
    for (let y = -width; y <= height + width; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y + width * slope);
      ctx.moveTo(0, y);
      ctx.lineTo(width, y - width * slope);
    }
    ctx.stroke();
  }
}

function drawShapePrimitive(ctx, stroke, width, height) {
  const x1 = stroke.start.x * width;
  const y1 = stroke.start.y * height;
  const x2 = stroke.end.x * width;
  const y2 = stroke.end.y * height;
  const lw = stroke.lineWidth || computeStrokeWidth('pen', 0.55);

  ctx.strokeStyle = stroke.color || SKETCH_COLORS[0].hex;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.kind === 'line') {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    return;
  }

  if (stroke.kind === 'arrow') {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(8, lw * 3.8);
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
    return;
  }

  if (stroke.kind === 'axes') {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    ctx.beginPath();
    // Y axis
    ctx.moveTo(minX, maxY);
    ctx.lineTo(minX, minY);
    ctx.lineTo(minX - 6, minY + 10);
    ctx.moveTo(minX, minY);
    ctx.lineTo(minX + 6, minY + 10);
    // X axis
    ctx.moveTo(minX, maxY);
    ctx.lineTo(maxX, maxY);
    ctx.lineTo(maxX - 10, maxY - 6);
    ctx.moveTo(maxX, maxY);
    ctx.lineTo(maxX - 10, maxY + 6);
    ctx.stroke();
    return;
  }

  if (stroke.kind === 'rect') {
    ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    return;
  }

  if (stroke.kind === 'circle') {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.max(1, Math.abs(x2 - x1) / 2);
    const ry = Math.max(1, Math.abs(y2 - y1) / 2);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  if (stroke.kind === 'hex') {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const r = Math.max(8, Math.hypot(x2 - x1, y2 - y1) / 2);
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      const px = cx + r * Math.cos(a);
      const py = cy + r * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
}

export function renderStrokesToCtx(
  ctx,
  strokes,
  width,
  height,
  {
    bg = SKETCH_BG,
    backgroundType = 'blank',
    underImage = null,
    underOpacity = 0.75,
    underScale = 1,
  } = {},
) {
  if (!ctx) return;
  ctx.save();
  drawBackground(ctx, width, height, backgroundType, bg);

  if (underImage && underImage.width > 0 && underImage.height > 0) {
    ctx.save();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, Number(underOpacity) || 0.75));
    const scaleFit = Math.min(width / underImage.width, height / underImage.height) * Math.max(0.25, Math.min(2, Number(underScale) || 1));
    const dw = underImage.width * scaleFit;
    const dh = underImage.height * scaleFit;
    ctx.drawImage(underImage, (width - dw) / 2, (height - dh) / 2, dw, dh);
    ctx.restore();
  }

  for (const stroke of Array.isArray(strokes) ? strokes : []) {
    if (!stroke) continue;
    if (stroke.kind && stroke.start && stroke.end) {
      drawShapePrimitive(ctx, stroke, width, height);
      continue;
    }

    const pts = Array.isArray(stroke.points) ? stroke.points : [];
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

    // Quadratic Bézier midpoint smoothing preserving pressure width modulation
    for (let i = 1; i < pts.length; i += 1) {
      const prev = pts[i - 1];
      const cur = pts[i];
      ctx.lineWidth = computeStrokeWidth(stroke.tool, (prev.pressure + cur.pressure) / 2);
      ctx.beginPath();
      if (i === 1) {
        ctx.moveTo(prev.x * width, prev.y * height);
        ctx.lineTo(((prev.x + cur.x) / 2) * width, ((prev.y + cur.y) / 2) * height);
      } else {
        const pprev = pts[i - 2];
        ctx.moveTo(((pprev.x + prev.x) / 2) * width, ((pprev.y + prev.y) / 2) * height);
        ctx.quadraticCurveTo(
          prev.x * width,
          prev.y * height,
          ((prev.x + cur.x) / 2) * width,
          ((prev.y + cur.y) / 2) * height,
        );
      }
      if (i === pts.length - 1) {
        ctx.lineTo(cur.x * width, cur.y * height);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}
