import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeId, normalizeBackup, normalizeCurio, normalizeSector,
  toFirestoreCurio, buildBackup, detectBackupFormat,
} from '../src/lib/schema.js';
import { parseWikiLinks, computeLinks } from '../src/lib/wikilinks.js';

const LEGACY_V2_SAMPLE = {
  version: 2,
  exportedAt: '2026-03-10T12:00:00.000Z',
  data: {
    sectors: [
      { id: 'sec_phys', name: 'Physics', icon: '⚡', color: 'sky' },
      { id: 'sec bad/id!', name: 'Weird Sector', icon: '🚀🔥', color: 'neon_pink' },
    ],
    curios: [
      {
        id: 'curio_1',
        title: 'Ohm Law',
        sectorId: 'sec_phys',
        template: 'study',
        rarity: 'rare',
        status: 'repaired',
        drillable: true,
        streak: 4,
        pinned: true,
        lore: 'Voltage drives current against [[Resistance]]',
        examSpec: 'V = I × R (Volts = Amps × Ohms)',
        negativeTrap: 'Mixing mA with A',
        tags: ['circuits', 'igcse'],
        linkedIds: ['curio_2'],
        createdAt: 1700000001000,
        legacyExtraNote: 'keep-me',
      },
      {
        id: 'curio_2',
        title: 'Resistance',
        sectorId: 'sec_phys',
        template: 'unknown_tpl',
        rarity: 'legendary',
        status: 'anything',
        streak: '2',
        lore: 'Opposition to charge flow',
        examSpec: 'R = ρL/A',
        createdAt: 1700000002000,
      },
    ],
    queue: [{ id: 'q_1', text: 'Check PID windup', createdAt: 1700000003000 }],
    countdowns: [{ id: 'cd_1', title: 'IGCSE Paper 4', date: '2026-05-15' }],
    profile: { xp: 250, soundEnabled: false, scratchpad: 'v = f λ' },
  },
};

test('imports legacy v2 wrapped backup preserving fields and defaulting v3 extensions', () => {
  const norm = normalizeBackup(LEGACY_V2_SAMPLE);
  assert.equal(norm.format, 'legacy-v2');
  assert.equal(norm.version, 2);
  assert.equal(norm.sectors.length, 2);
  assert.equal(norm.sectors[1].id, 'secbadid');
  assert.equal(norm.sectors[1].color, 'sky');
  assert.equal(norm.sectors[1].icon, '🚀🔥');

  // Sorted newest-first by createdAt
  assert.equal(norm.curios[0].id, 'curio_2');
  assert.equal(norm.curios[0].template, 'study');
  assert.equal(norm.curios[0].rarity, 'common');
  assert.equal(norm.curios[0].status, 'corrupted');
  assert.equal(norm.curios[0].drillable, true);
  assert.equal(norm.curios[0].streak, 2);
  assert.equal(norm.curios[0].modelRef, null);
  assert.equal(norm.curios[0].origin, 'manual');
  assert.equal(norm.curios[0].updatedAt, 0);

  // Unknown fields pass through untouched
  const ohm = norm.curios.find((c) => c.id === 'curio_1');
  assert.equal(ohm.legacyExtraNote, 'keep-me');
  assert.equal(ohm.pinned, true);
  assert.equal(norm.profile.xp, 250);
  assert.equal(norm.profile.soundEnabled, false);
});

test('imports legacy raw root backup object', () => {
  const raw = { sectors: [{ id: 's1', name: 'Robotics', color: 'orange' }], curios: [{ id: 'c1', title: 'Servo', drillable: false }] };
  const norm = normalizeBackup(raw);
  assert.equal(norm.format, 'legacy-raw');
  assert.equal(norm.curios[0].drillable, false);
  assert.equal(norm.profile, null);
});

test('detectBackupFormat rejects invalid objects', () => {
  assert.throws(() => detectBackupFormat(null));
  assert.throws(() => detectBackupFormat({ hello: 'world' }));
});

test('sanitizeId strips illegal chars and generates fallback when empty', () => {
  assert.equal(sanitizeId('ab-c_12/3!', 'curio'), 'ab-c_123');
  assert.match(sanitizeId('!!!', 'sec'), /^sec_/);
});

test('normalizeSector handles defaults and unicode emoji slicing', () => {
  const s = normalizeSector({ id: 'sec_x', name: '', icon: '🤖✨💡', color: 'invalid' });
  assert.equal(s.name, 'Sector');
  assert.equal(s.color, 'sky');
  assert.equal(s.icon, '🤖✨');
});

test('toFirestoreCurio emits legacy body without id and includes modelRef only when set', () => {
  const base = normalizeCurio({ id: 'curio_9', title: 'Bracket', lore: 'CAD', examSpec: '2mm wall' });
  const doc = toFirestoreCurio(base);
  assert.equal('id' in doc, false);
  assert.equal('modelRef' in doc, false);
  assert.equal(doc.schemaVersion, 3);
  assert.equal(doc.drillable, true);
  assert.equal(doc.status, 'corrupted');
  assert.ok(Array.isArray(doc.tags) && Array.isArray(doc.linkedIds));

  const withModel = toFirestoreCurio({
    ...base,
    origin: 'herta',
    modelRef: { id: 'm1', name: 'bracket.stl', format: 'STL', sizeBytes: 4096 },
  });
  assert.equal(withModel.origin, 'herta');
  assert.deepEqual(withModel.modelRef, {
    id: 'm1', name: 'bracket.stl', format: 'stl', sizeBytes: 4096, storage: 'local', addedAt: 0,
  });
});

test('buildBackup v3 stays legacy-readable and round-trips cleanly', () => {
  const first = normalizeBackup(LEGACY_V2_SAMPLE);
  const v3 = buildBackup({ ...first, profile: first.profile });
  assert.equal(v3.version, 3);
  assert.ok(v3.data && Array.isArray(v3.data.curios) && Array.isArray(v3.data.sectors));
  const second = normalizeBackup(v3);
  assert.equal(second.format, 'v3');
  assert.equal(second.curios.length, 2);
  assert.equal(second.curios.find((c) => c.id === 'curio_1').legacyExtraNote, 'keep-me');
});

test('wiki-link parsing and backlink computation match legacy semantics', () => {
  assert.deepEqual(parseWikiLinks('See [[Ohm Law]] and [[Power]] and [[Ohm Law]]'), ['Ohm Law', 'Power']);
  const c1 = normalizeCurio({ id: 'a', title: 'Ohm Law', lore: 'Links [[Resistance]]', linkedIds: ['b'] });
  const c2 = normalizeCurio({ id: 'b', title: 'Resistance', lore: 'Depends on [[Ohm Law]]', linkedIds: [] });
  const c3 = normalizeCurio({ id: 'c', title: 'Power', lore: 'Uses [[Missing Node]]', linkedIds: [] });
  const res1 = computeLinks([c1, c2, c3], c1);
  assert.deepEqual(res1.outgoing.map((x) => x.id), ['b']);
  assert.deepEqual(res1.backlinks.map((x) => x.id), ['b']);
  const res3 = computeLinks([c1, c2, c3], c3);
  assert.equal(res3.outgoing.length, 0);
});
