/**
 * Read-Only Showcase Mode bundle builder & parser.
 * Strictly strips all personal data: no API keys, no <USER_MEMORY>, no chat
 * history, no auth UID/email, no live MQTT credentials, and no SM-2 review stats.
 * Pure module (runs directly in Node tests and browsers).
 */
import { stripBase64ImagesForStorage } from './imageAttach.js';

export const SHOWCASE_SCHEMA_VERSION = 1;
export const SHOWCASE_BUNDLE_TYPE = 'curio-showcase';

const FORBIDDEN_KEY_RE = /apiKey|password|username|token|secret|uid|email|memory|chat|mqttUrl|clientId|nextReviewAt|intervalDays|easeFactor|streak|lastReviewedAt/i;

export function arrayBufferToBase64(buf) {
  if (!buf) return '';
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(b64) {
  const clean = String(b64 || '').trim();
  if (!clean) return null;
  if (typeof Buffer !== 'undefined') {
    const u = Buffer.from(clean, 'base64');
    return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function sanitizeShowcaseCurio(c) {
  const clean = {
    id: String(c?.id || '').trim(),
    title: stripBase64ImagesForStorage(String(c?.title || 'Untitled').trim()),
    sectorId: String(c?.sectorId || 'none'),
    template: ['study', 'build', 'insight'].includes(c?.template) ? c.template : 'build',
    rarity: ['common', 'rare', 'mythic'].includes(c?.rarity) ? c.rarity : 'rare',
    lore: stripBase64ImagesForStorage(String(c?.lore || '')),
    examSpec: stripBase64ImagesForStorage(String(c?.examSpec || '')),
    negativeTrap: stripBase64ImagesForStorage(String(c?.negativeTrap || '')),
    tags: Array.isArray(c?.tags) ? c.tags.map((t) => String(t).trim()).filter(Boolean) : [],
    linkedIds: Array.isArray(c?.linkedIds) ? c.linkedIds.map((id) => String(id).trim()).filter(Boolean) : [],
  };
  if (c?.equationConfig && typeof c.equationConfig === 'object' && c.equationConfig.expression) {
    clean.equationConfig = {
      expression: String(c.equationConfig.expression),
      dependentVar: String(c.equationConfig.dependentVar || 'y'),
      independentVar: String(c.equationConfig.independentVar || 'x'),
      params: Array.isArray(c.equationConfig.params)
        ? c.equationConfig.params.map((p) => ({
          name: String(p?.name || ''),
          min: Number(p?.min) || 0,
          max: Number(p?.max) || 10,
          step: Number(p?.step) || 0.1,
          default: Number(p?.default) || 1,
          unit: String(p?.unit || ''),
        })).filter((p) => p.name)
        : [],
    };
  }
  if (c?.modelRef && typeof c.modelRef === 'object' && c.modelRef.name) {
    clean.modelRef = {
      name: String(c.modelRef.name),
      format: String(c.modelRef.format || 'stl'),
    };
  }
  return clean;
}

function scrubUnknownSecrets(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(scrubUnknownSecrets);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_KEY_RE.test(k)) continue;
    out[k] = scrubUnknownSecrets(v);
  }
  return out;
}

export function buildShowcaseBundle({
  title = 'Engineering Showcase',
  description = '',
  sectorId = 'All',
  sectors = [],
  curios = [],
  assembly = null,
  telemetry = null,
} = {}) {
  const allSectors = Array.isArray(sectors) ? sectors : [];
  const allCurios = Array.isArray(curios) ? curios : [];
  const filteredCurios = sectorId && sectorId !== 'All'
    ? allCurios.filter((c) => c?.sectorId === sectorId)
    : allCurios;
  const usedSectorIds = new Set(filteredCurios.map((c) => c?.sectorId).filter(Boolean));
  const cleanSectors = allSectors
    .filter((s) => s && (sectorId === 'All' || s.id === sectorId || usedSectorIds.has(s.id)))
    .map((s) => ({
      id: String(s.id),
      name: String(s.name || 'Project'),
      icon: String(s.icon || '◈'),
      color: String(s.color || 'cyan'),
    }));

  const bundle = {
    type: SHOWCASE_BUNDLE_TYPE,
    schemaVersion: SHOWCASE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    title: stripBase64ImagesForStorage(String(title || 'Engineering Showcase').trim()).slice(0, 120),
    description: stripBase64ImagesForStorage(String(description || '').trim()).slice(0, 600),
    sectors: cleanSectors,
    curios: filteredCurios.map(sanitizeShowcaseCurio),
    assembly: null,
    telemetry: null,
  };

  if (assembly && typeof assembly === 'object' && assembly.name && assembly.dataBase64) {
    bundle.assembly = {
      name: String(assembly.name),
      format: ['stl', 'glb', 'gltf'].includes(String(assembly.format || '').toLowerCase())
        ? String(assembly.format).toLowerCase()
        : 'stl',
      dataBase64: String(assembly.dataBase64),
      meta: assembly.meta ? scrubUnknownSecrets(assembly.meta) : null,
    };
  }

  if (telemetry && typeof telemetry === 'object' && typeof telemetry.csvText === 'string' && telemetry.csvText.trim()) {
    bundle.telemetry = {
      fileName: String(telemetry.fileName || 'telemetry-replay.csv'),
      csvText: telemetry.csvText,
    };
  }

  return bundle;
}

export function parseShowcaseBundle(input) {
  let raw = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch {
      throw new Error('Invalid JSON in showcase file.');
    }
  }
  if (!raw || typeof raw !== 'object' || raw.type !== SHOWCASE_BUNDLE_TYPE) {
    throw new Error('Not a valid .curio-showcase.json bundle (missing type="curio-showcase").');
  }

  return {
    type: SHOWCASE_BUNDLE_TYPE,
    schemaVersion: Number(raw.schemaVersion) || SHOWCASE_SCHEMA_VERSION,
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : new Date().toISOString(),
    title: stripBase64ImagesForStorage(String(raw.title || 'Engineering Showcase').trim()),
    description: stripBase64ImagesForStorage(String(raw.description || '').trim()),
    sectors: Array.isArray(raw.sectors)
      ? raw.sectors.map((s) => ({
        id: String(s?.id || ''),
        name: String(s?.name || 'Project'),
        icon: String(s?.icon || '◈'),
        color: String(s?.color || 'cyan'),
      })).filter((s) => s.id)
      : [],
    curios: Array.isArray(raw.curios) ? raw.curios.map(sanitizeShowcaseCurio).filter((c) => c.title) : [],
    assembly: (raw.assembly && typeof raw.assembly === 'object' && raw.assembly.name && raw.assembly.dataBase64)
      ? {
        name: String(raw.assembly.name),
        format: ['stl', 'glb', 'gltf'].includes(String(raw.assembly.format || '').toLowerCase())
          ? String(raw.assembly.format).toLowerCase()
          : 'stl',
        dataBase64: String(raw.assembly.dataBase64),
        meta: raw.assembly.meta ? scrubUnknownSecrets(raw.assembly.meta) : null,
      }
      : null,
    telemetry: (raw.telemetry && typeof raw.telemetry === 'object' && typeof raw.telemetry.csvText === 'string')
      ? {
        fileName: String(raw.telemetry.fileName || 'telemetry-replay.csv'),
        csvText: raw.telemetry.csvText,
      }
      : null,
  };
}
