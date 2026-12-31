import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getActiveUiCurio,
  formatCurioRecord,
  lookupCurio,
  queryCurios,
} from '../src/services/herta/curioQuery.js';
import { buildHertaSystemPrompt } from '../src/services/herta/persona.js';

const SECTORS = [
  { id: 'sec_phys', name: 'Physics' },
  { id: 'sec_bio', name: 'Biology' },
  { id: 'sec_cad', name: 'Robotics CAD' },
];

const CURIOS = [
  {
    id: 'curio_cm',
    title: 'Circular Motion & Centripetal Force',
    sectorId: 'sec_phys',
    template: 'study',
    rarity: 'rare',
    status: 'corrupted',
    drillable: true,
    streak: 0,
    pinned: true,
    origin: 'manual',
    lore: 'Net inward force bends velocity direction without changing speed. Links to [[Osmosis]] and [[Nonexistent Ghost]].',
    examSpec: 'F_c = mv^2 / r = m omega^2 r',
    negativeTrap: 'Centrifugal force is fictitious in an inertial frame.',
    tags: ['Mechanics', 'kinematics'],
    linkedIds: [],
    modelRef: {
      id: 'mdl_1',
      name: 'flywheel.stl',
      format: 'stl',
      sizeBytes: 1024,
      storage: 'local',
      meta: { dimensions: { x: 80, y: 80, z: 12 }, triangles: 4096 },
    },
    createdAt: Date.UTC(2026, 0, 1, 12, 0, 0),
    updatedAt: Date.UTC(2026, 0, 2, 12, 0, 0),
  },
  {
    id: 'curio_osm',
    title: 'Osmosis',
    sectorId: 'sec_bio',
    template: 'study',
    rarity: 'common',
    status: 'repaired',
    drillable: true,
    streak: 4,
    pinned: false,
    origin: 'herta',
    lore: 'Net diffusion of water across a semipermeable membrane toward lower water potential.',
    examSpec: 'High water potential -> low water potential',
    negativeTrap: 'Do not confuse solute concentration with water potential.',
    tags: ['transport', 'membrane'],
    linkedIds: ['curio_cm'],
    modelRef: null,
    createdAt: Date.UTC(2026, 0, 3, 12, 0, 0),
    updatedAt: 0,
  },
  {
    id: 'curio_arc',
    title: 'Motion Notes Archive',
    sectorId: 'none',
    template: 'insight',
    rarity: 'common',
    status: 'corrupted',
    drillable: false,
    streak: 0,
    pinned: false,
    origin: 'manual',
    lore: 'Reference notes on circular motion history.',
    examSpec: 'Historical background only.',
    negativeTrap: '',
    tags: ['archive'],
    linkedIds: [],
    modelRef: null,
    createdAt: Date.UTC(2026, 0, 4, 12, 0, 0),
    updatedAt: 0,
  },
];

test('getActiveUiCurio prioritizes inspectCurioId and guards editing/repair by centerTab', () => {
  assert.equal(getActiveUiCurio(null), null);
  assert.equal(
    getActiveUiCurio({ centerTab: 'graph', editingCurioId: 'curio_cm', repairCurioId: 'curio_osm' }),
    null,
  );
  assert.deepEqual(
    getActiveUiCurio({ inspectCurioId: 'curio_osm', centerTab: 'forge', editingCurioId: 'curio_cm' }),
    { id: 'curio_osm', mode: 'inspecting' },
  );
  assert.deepEqual(
    getActiveUiCurio({ centerTab: 'forge', editingCurioId: 'curio_cm' }),
    { id: 'curio_cm', mode: 'editing' },
  );
  assert.deepEqual(
    getActiveUiCurio({ centerTab: 'repair', repairCurioId: 'curio_osm' }),
    { id: 'curio_osm', mode: 'drilling' },
  );
});

test('formatCurioRecord returns full fields, links, unresolved wikilinks, modelRef, ISO dates, and truncates long fields', () => {
  const rec = formatCurioRecord(CURIOS[0], { sectors: SECTORS, curios: CURIOS });
  assert.deepEqual(rec.sector, { id: 'sec_phys', name: 'Physics' });
  assert.equal(rec.status, 'corrupted');
  assert.equal(rec.examSpec, 'F_c = mv^2 / r = m omega^2 r');
  assert.equal(rec.negativeTrap, 'Centrifugal force is fictitious in an inertial frame.');
  assert.deepEqual(rec.tags, ['Mechanics', 'kinematics']);
  assert.deepEqual(rec.outgoingLinks, [{ id: 'curio_osm', title: 'Osmosis' }]);
  assert.deepEqual(rec.backlinks, [{ id: 'curio_osm', title: 'Osmosis' }]);
  assert.deepEqual(rec.unresolvedWikiLinks, ['Nonexistent Ghost']);
  assert.equal(rec.modelRef.name, 'flywheel.stl');
  assert.equal(rec.createdAt, '2026-01-01T12:00:00.000Z');
  assert.equal(rec.updatedAt, '2026-01-02T12:00:00.000Z');

  const arc = formatCurioRecord(CURIOS[2], { sectors: SECTORS, curios: CURIOS });
  assert.deepEqual(arc.sector, { id: 'none', name: 'Unassigned' });
  assert.equal(arc.status, 'archive');
  assert.equal(arc.updatedAt, null);

  const longCurio = { ...CURIOS[1], lore: 'x'.repeat(100) };
  const clipped = formatCurioRecord(longCurio, { sectors: SECTORS, curios: CURIOS, maxFieldChars: 20 });
  assert.match(clipped.lore, /\.\.\.\[truncated 80 chars\]$/);
});

test('lookupCurio handles id, exact title, partial title, ambiguity, content fallback, active UI, single curio, and misses', () => {
  assert.equal(lookupCurio({ curios: [], sectors: SECTORS }).ok, false);

  const byId = lookupCurio({ curios: CURIOS, sectors: SECTORS, identifier: 'curio_cm' });
  assert.equal(byId.ok, true);
  assert.equal(byId.matchedBy, 'id');
  assert.equal(byId.curio.id, 'curio_cm');

  const byExact = lookupCurio({ curios: CURIOS, sectors: SECTORS, identifier: 'osmosis' });
  assert.equal(byExact.matchedBy, 'exact_title');
  assert.equal(byExact.curio.id, 'curio_osm');

  const byPartial = lookupCurio({ curios: CURIOS, sectors: SECTORS, identifier: 'centripetal' });
  assert.equal(byPartial.matchedBy, 'partial_title');
  assert.equal(byPartial.curio.id, 'curio_cm');

  const ambig = lookupCurio({ curios: CURIOS, sectors: SECTORS, identifier: 'motion' });
  assert.equal(ambig.ok, true);
  assert.equal(ambig.matchedBy, 'partial_title');
  assert.equal(ambig.ambiguous, true);
  assert.equal(ambig.matchCount, 2);
  assert.equal(ambig.matches.length, 2);

  const fallback = lookupCurio({ curios: CURIOS, sectors: SECTORS, identifier: 'semipermeable' });
  assert.equal(fallback.matchedBy, 'content_fallback');
  assert.equal(fallback.curio.id, 'curio_osm');

  const active = lookupCurio({ curios: CURIOS, sectors: SECTORS, identifier: '', activeCurioId: 'curio_osm' });
  assert.equal(active.matchedBy, 'active_ui');
  assert.equal(active.curio.id, 'curio_osm');

  const single = lookupCurio({ curios: [CURIOS[0]], sectors: SECTORS, identifier: '' });
  assert.equal(single.matchedBy, 'only_curio');
  assert.equal(single.curio.id, 'curio_cm');

  const blankMulti = lookupCurio({ curios: CURIOS, sectors: SECTORS, identifier: '' });
  assert.equal(blankMulti.ok, false);
  assert.equal(blankMulti.availableTitles.length, 3);

  const miss = lookupCurio({ curios: CURIOS, sectors: SECTORS, identifier: 'quantum banana' });
  assert.equal(miss.ok, false);
  assert.match(miss.error, /No Curio matched/);
  assert.equal(miss.availableTitles.length, 3);
});

test('queryCurios supports vault, status, tag, pinnedOnly, multi-word query, and limit clamping', () => {
  const all = queryCurios({ curios: CURIOS, sectors: SECTORS });
  assert.equal(all.ok, true);
  assert.equal(all.totalVaultCurios, 3);
  assert.equal(all.matchedCount, 3);
  assert.equal(all.truncated, false);

  const phys = queryCurios({ curios: CURIOS, sectors: SECTORS, vault: 'Physics' });
  assert.deepEqual(phys.curios.map((c) => c.id), ['curio_cm']);

  const partialVault = queryCurios({ curios: CURIOS, sectors: SECTORS, vault: 'bio' });
  assert.deepEqual(partialVault.curios.map((c) => c.id), ['curio_osm']);

  const unassigned = queryCurios({ curios: CURIOS, sectors: SECTORS, vault: 'unassigned' });
  assert.deepEqual(unassigned.curios.map((c) => c.id), ['curio_arc']);

  const missingVault = queryCurios({ curios: CURIOS, sectors: SECTORS, vault: 'Alchemy' });
  assert.equal(missingVault.matchedCount, 0);
  assert.match(missingVault.note, /No sector\/vault matched/);
  assert.equal(missingVault.availableSectors.length, 3);

  assert.deepEqual(queryCurios({ curios: CURIOS, sectors: SECTORS, status: 'corrupted' }).curios.map((c) => c.id), ['curio_cm']);
  assert.deepEqual(queryCurios({ curios: CURIOS, sectors: SECTORS, status: 'repaired' }).curios.map((c) => c.id), ['curio_osm']);
  assert.deepEqual(queryCurios({ curios: CURIOS, sectors: SECTORS, status: 'archive' }).curios.map((c) => c.id), ['curio_arc']);

  assert.deepEqual(queryCurios({ curios: CURIOS, sectors: SECTORS, tag: '#mechanics' }).curios.map((c) => c.id), ['curio_cm']);
  assert.deepEqual(queryCurios({ curios: CURIOS, sectors: SECTORS, tag: 'membrane' }).curios.map((c) => c.id), ['curio_osm']);

  assert.deepEqual(queryCurios({ curios: CURIOS, sectors: SECTORS, pinnedOnly: true }).curios.map((c) => c.id), ['curio_cm']);

  const multi = queryCurios({ curios: CURIOS, sectors: SECTORS, query: 'flywheel fictitious' });
  assert.deepEqual(multi.curios.map((c) => c.id), ['curio_cm']);

  const limited = queryCurios({ curios: CURIOS, sectors: SECTORS, limit: 1 });
  assert.equal(limited.returnedCount, 1);
  assert.equal(limited.matchedCount, 3);
  assert.equal(limited.truncated, true);

  const many = Array.from({ length: 30 }, (_, i) => ({ ...CURIOS[1], id: `c_${i}`, title: `Item ${i}` }));
  assert.equal(queryCurios({ curios: many, sectors: SECTORS, limit: 999 }).returnedCount, 25);
  assert.equal(queryCurios({ curios: many, sectors: SECTORS, limit: -5 }).returnedCount, 10);
});

test('buildHertaSystemPrompt includes Curio tool protocol, sector tags, and active Curio', () => {
  const prompt = buildHertaSystemPrompt({
    sectors: SECTORS,
    curios: CURIOS,
    activeCurio: { id: 'curio_cm', title: 'Circular Motion & Centripetal Force', mode: 'inspecting' },
  });
  assert.match(prompt, /get_curio/);
  assert.match(prompt, /search_curios/);
  assert.match(prompt, /NEVER claim you cannot see Curio contents/);
  assert.match(prompt, /Circular Motion & Centripetal Force \[Physics\] \(CORRUPT\) \[3D:flywheel\.stl\]/);
  assert.match(prompt, /Currently Open Curio \(inspecting\): curio_cm \| Circular Motion & Centripetal Force/);
  assert.match(prompt, /THE Herta/);
});
