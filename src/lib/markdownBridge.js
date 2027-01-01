/**
 * Obsidian / Markdown two-way bridge using JSZip.
 * Exports Curios as a .zip of .md notes with YAML frontmatter and [[Title]] wikilinks,
 * and parses .md files or .zip archives back into a pack object for PackImportModal.
 */
import JSZip from 'jszip';
import { normalizeCurio, normalizeSector, uid } from './schema.js';
import { PACK_SCHEMA_ID, PACK_SCHEMA_VERSION } from './packPortability.js';
import { parseWikiLinks } from './wikilinks.js';

function sanitizeFilename(title, fallback = 'curio') {
  const clean = String(title || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 72)
    .trim();
  return clean || fallback;
}

function yamlQuote(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function curioToMarkdown(curio, sectorName = 'Unassigned', titleById = new Map()) {
  const tags = Array.isArray(curio?.tags) ? curio.tags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean) : [];
  const linkedTitles = (Array.isArray(curio?.linkedIds) ? curio.linkedIds : [])
    .map((lid) => titleById.get(lid))
    .filter(Boolean);

  const frontmatter = [
    '---',
    `id: ${yamlQuote(curio.id)}`,
    `title: ${yamlQuote(curio.title)}`,
    `subject: ${yamlQuote(sectorName || 'Unassigned')}`,
    `tags: [${tags.map((t) => yamlQuote(t)).join(', ')}]`,
    `status: ${curio.status === 'repaired' ? 'repaired' : 'corrupted'}`,
    `ease: ${Number.isFinite(Number(curio.easeFactor)) ? Number(curio.easeFactor) : 2.5}`,
    `interval: ${Number.isFinite(Number(curio.intervalDays)) ? Number(curio.intervalDays) : 0}`,
    `template: ${curio.template || 'study'}`,
    `rarity: ${curio.rarity || 'common'}`,
    `drillable: ${curio.drillable !== false}`,
    '---',
  ].join('\n');

  const sections = [
    frontmatter,
    '',
    `# ${curio.title}`,
    '',
    '## First-Principles Lore',
    String(curio.lore || '').trim(),
    '',
    '## Exam Spec',
    String(curio.examSpec || '').trim(),
  ];

  if (curio.negativeTrap) {
    sections.push('', '## Negative Curio', String(curio.negativeTrap).trim());
  }

  if (linkedTitles.length > 0) {
    sections.push('', '## Links', ...linkedTitles.map((t) => `- [[${t}]]`));
  }

  return `${sections.join('\n')}\n`;
}

function unquoteYaml(raw) {
  const s = String(raw ?? '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return s;
}

function parseFrontmatter(text) {
  const src = String(text || '').replace(/\r\n/g, '\n');
  if (!src.startsWith('---\n')) return { meta: {}, body: src };
  const endIdx = src.indexOf('\n---', 4);
  if (endIdx < 0) return { meta: {}, body: src };
  const rawYaml = src.slice(4, endIdx);
  const body = src.slice(endIdx + 4).replace(/^\n+/, '');
  const meta = {};
  let currentListKey = null;

  for (const line of rawYaml.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const listMatch = /^\s*-\s+(.*)$/.exec(line);
    if (listMatch && currentListKey) {
      meta[currentListKey] = [...(meta[currentListKey] || []), unquoteYaml(listMatch[1])];
      continue;
    }
    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) {
      currentListKey = null;
      continue;
    }
    const key = kv[1].trim().toLowerCase();
    const valRaw = kv[2].trim();
    if (!valRaw) {
      meta[key] = [];
      currentListKey = key;
      continue;
    }
    currentListKey = null;
    if (valRaw.startsWith('[') && valRaw.endsWith(']')) {
      const inner = valRaw.slice(1, -1).trim();
      meta[key] = inner
        ? inner.split(',').map((item) => unquoteYaml(item)).filter(Boolean)
        : [];
    } else if (valRaw === 'true' || valRaw === 'false') {
      meta[key] = valRaw === 'true';
    } else {
      meta[key] = unquoteYaml(valRaw);
    }
  }

  return { meta, body };
}

export function markdownToCurio(mdText, fileName = '') {
  const { meta, body } = parseFrontmatter(mdText);
  const fallbackTitle = String(fileName || '')
    .split('/').pop()
    .replace(/\.md$/i, '')
    .trim() || 'Untitled Note';

  // Extract optional # Heading
  let title = String(meta.title || '').trim();
  const h1Match = /^#\s+(.+)$/m.exec(body);
  if (!title && h1Match) title = h1Match[1].trim();
  if (!title) title = fallbackTitle;

  const sections = { lore: '', examSpec: '', negativeTrap: '', links: '' };
  let active = 'lore';
  for (const line of body.split('\n')) {
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      const heading = h2[1].trim().toLowerCase();
      if (heading.includes('exam spec') || heading === 'spec') active = 'examSpec';
      else if (heading.includes('negative') || heading.includes('trap')) active = 'negativeTrap';
      else if (heading.includes('link')) active = 'links';
      else if (heading.includes('lore') || heading.includes('explanation')) active = 'lore';
      else active = 'lore';
      continue;
    }
    if (/^#\s+/.test(line)) continue;
    sections[active] = sections[active] ? `${sections[active]}\n${line}` : line;
  }

  const wikiTitles = parseWikiLinks(body);
  const tags = Array.isArray(meta.tags)
    ? meta.tags.map((t) => String(t).replace(/^#/, '').trim().toLowerCase()).filter(Boolean)
    : typeof meta.tags === 'string' && meta.tags
      ? meta.tags.split(',').map((t) => t.replace(/^#/, '').trim().toLowerCase()).filter(Boolean)
      : [];

  const easeNum = Number(meta.ease ?? meta.easeFactor);
  const intNum = Number(meta.interval ?? meta.intervalDays);

  return {
    curio: normalizeCurio({
      id: meta.id || uid('curio'),
      title,
      template: meta.template || 'study',
      rarity: meta.rarity || 'common',
      status: meta.status === 'repaired' ? 'repaired' : 'corrupted',
      drillable: meta.drillable !== false,
      easeFactor: Number.isFinite(easeNum) && easeNum >= 1.3 ? easeNum : 2.5,
      intervalDays: Number.isFinite(intNum) && intNum >= 0 ? intNum : 0,
      lore: sections.lore.trim(),
      examSpec: sections.examSpec.trim(),
      negativeTrap: sections.negativeTrap.trim(),
      tags,
      linkedIds: [],
    }),
    subjectName: String(meta.subject || 'Unassigned').trim() || 'Unassigned',
    wikiTitles,
  };
}

export async function exportCuriosToMarkdownZip({ curios = [], sectors = [], sectorId = 'All' } = {}) {
  const zip = new JSZip();
  const sectorNameById = new Map((Array.isArray(sectors) ? sectors : []).map((s) => [s.id, s.name]));
  const filtered = (Array.isArray(curios) ? curios : []).filter(
    (c) => c && (sectorId === 'All' || !sectorId || c.sectorId === sectorId),
  );
  const titleById = new Map(filtered.map((c) => [c.id, c.title]));
  const usedNames = new Set();

  for (const c of filtered) {
    const secName = sectorNameById.get(c.sectorId) || 'Unassigned';
    const folder = sanitizeFilename(secName, 'Unassigned');
    let base = sanitizeFilename(c.title, c.id);
    let path = `${folder}/${base}.md`;
    let n = 2;
    while (usedNames.has(path.toLowerCase())) {
      path = `${folder}/${base}-${n}.md`;
      n += 1;
    }
    usedNames.add(path.toLowerCase());
    zip.file(path, curioToMarkdown(c, secName, titleById));
  }

  return zip.generateAsync({ type: 'uint8array' });
}

export async function importMarkdownZipOrEntries(input) {
  let entries = [];
  if (Array.isArray(input)) {
    entries = input.filter((e) => e && typeof e.text === 'string');
  } else {
    const zip = await JSZip.loadAsync(input);
    const mdPaths = Object.keys(zip.files).filter((p) => /\.md$/i.test(p) && !zip.files[p].dir);
    for (const path of mdPaths) {
      const text = await zip.files[path].async('string');
      entries.push({ name: path, text });
    }
  }

  const parsed = entries.map((e) => markdownToCurio(e.text, e.name));
  const sectorByName = new Map();
  const sectors = [];
  const ensureSector = (name) => {
    const clean = String(name || '').trim();
    if (!clean || clean.toLowerCase() === 'unassigned') return 'none';
    const key = clean.toLowerCase();
    if (sectorByName.has(key)) return sectorByName.get(key).id;
    const sec = normalizeSector({ id: uid('sec'), name: clean, icon: '◈', color: 'sky' });
    sectorByName.set(key, sec);
    sectors.push(sec);
    return sec.id;
  };

  const titleToId = new Map(parsed.map((p) => [p.curio.title.trim().toLowerCase(), p.curio.id]));
  const curios = parsed.map((p) => {
    const sectorId = ensureSector(p.subjectName);
    const linkedIds = [...new Set(
      p.wikiTitles
        .map((t) => titleToId.get(String(t).trim().toLowerCase()))
        .filter((id) => id && id !== p.curio.id),
    )];
    return {
      ...p.curio,
      sectorId,
      linkedIds,
    };
  });

  return {
    schema: PACK_SCHEMA_ID,
    version: PACK_SCHEMA_VERSION,
    meta: { title: 'Obsidian / Markdown Import', count: curios.length },
    sectors,
    curios,
  };
}
