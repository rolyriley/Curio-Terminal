import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubjectPack,
  parseSubjectPack,
  diffIncomingPack,
  applyPackImportResolutions,
} from '../src/lib/packPortability.js';
import {
  curioToMarkdown,
  markdownToCurio,
  exportCuriosToMarkdownZip,
  importMarkdownZipOrEntries,
} from '../src/lib/markdownBridge.js';
import { createOfflineQueue } from '../src/services/offlineQueue.js';

test('buildSubjectPack strips personal secrets, API keys, base64 images, and resets SM-2 when cleanTemplate is true', () => {
  const curios = [
    {
      id: 'c1',
      title: 'Ohm Law',
      sectorId: 'phys',
      lore: 'See data:image/png;base64,AAAA',
      examSpec: 'V = IR',
      negativeTrap: 'Keep units in ohms',
      tags: ['circuits'],
      linkedIds: ['c2'],
      status: 'repaired',
      streak: 7,
      pinned: true,
      intervalDays: 14,
      easeFactor: 2.8,
      nextReviewAt: 9999999,
      apiKey: 'secret_should_strip',
    },
    {
      id: 'c2',
      title: 'Other Subject',
      sectorId: 'chem',
      lore: 'Acid-base',
      examSpec: 'pH = -log[H+]',
      tags: ['chem'],
      linkedIds: [],
    },
  ];
  const sectors = [
    { id: 'phys', name: 'Physics', icon: '⚡', color: 'cyan' },
    { id: 'chem', name: 'Chemistry', icon: '🧪', color: 'emerald' },
  ];

  const pack = buildSubjectPack({ curios, sectors, sectorId: 'phys', cleanTemplate: true });
  const raw = JSON.stringify(pack);
  assert.equal(raw.includes('data:image/'), false);
  assert.equal(raw.includes('secret_should_strip'), false);
  assert.equal(pack.curios.length, 1);
  assert.equal(pack.sectors.length, 1);
  assert.equal(pack.curios[0].status, 'corrupted');
  assert.equal(pack.curios[0].streak, 0);
  assert.equal(pack.curios[0].intervalDays, 0);
  assert.equal(pack.curios[0].easeFactor, 2.5);
  assert.equal(pack.curios[0].nextReviewAt, null);
  assert.deepEqual(pack.curios[0].linkedIds, []); // c2 filtered out
});

test('git-style pack import diff classifies new/updated/conflict and preserves SM-2 stats on merge', () => {
  const localCurios = [
    {
      id: 'c1',
      title: 'Buck Converter',
      sectorId: 'eng',
      lore: 'Old lore',
      examSpec: 'Vout = D * Vin',
      negativeTrap: 'Check CCM',
      tags: ['power'],
      linkedIds: [],
      status: 'repaired',
      streak: 5,
      pinned: true,
      intervalDays: 12,
      easeFactor: 2.75,
      nextReviewAt: 1700500000000,
      updatedAt: 1000,
    },
    {
      id: 'c2',
      title: 'PID Loop',
      sectorId: 'eng',
      lore: 'Local detailed lore',
      examSpec: 'u = Kp e + Ki int e + Kd de/dt',
      negativeTrap: 'Windup',
      tags: ['control'],
      linkedIds: [],
      status: 'repaired',
      streak: 3,
      pinned: false,
      intervalDays: 6,
      easeFactor: 2.4,
      nextReviewAt: 1700400000000,
      updatedAt: 5000,
    },
  ];
  const incomingPack = parseSubjectPack({
    schema: 'curio-pack',
    version: 1,
    sectors: [{ id: 'eng', name: 'Robotics', icon: '🤖', color: 'cyan' }],
    curios: [
      { id: 'c1', title: 'Buck Converter', sectorId: 'eng', lore: 'Updated richer lore', examSpec: 'Vout = D * Vin', negativeTrap: 'Check CCM/DCM', tags: ['buck'], updatedAt: 9000 },
      { id: 'c2', title: 'PID Loop', sectorId: 'eng', lore: 'Different older lore', examSpec: 'u = Kp e', updatedAt: 2000 },
      { id: 'c3', title: 'Snell Law', sectorId: 'eng', lore: 'Refraction', examSpec: 'n1 sin1 = n2 sin2', updatedAt: 9000 },
    ],
  });

  const diff = diffIncomingPack(incomingPack, localCurios);
  assert.deepEqual(diff.summary, { newCount: 1, updatedCount: 1, conflictCount: 1, identicalCount: 0 });

  const applied = applyPackImportResolutions({
    diffItems: diff.items,
    resolutions: {
      [diff.items[0].key]: 'merge_preserve_sm2',
      [diff.items[1].key]: 'keep_mine',
      [diff.items[2].key]: 'import_new',
    },
    localCurios,
    localSectors: [{ id: 'eng', name: 'Robotics', icon: '🤖', color: 'cyan' }],
    incomingSectors: incomingPack.sectors,
  });

  const mergedC1 = applied.nextCurios.find((c) => c.id === 'c1');
  assert.equal(mergedC1.lore, 'Updated richer lore');
  assert.equal(mergedC1.intervalDays, 12);
  assert.equal(mergedC1.easeFactor, 2.75);
  assert.equal(mergedC1.streak, 5);
  assert.equal(mergedC1.pinned, true);
  assert.equal(mergedC1.nextReviewAt, 1700500000000);
  assert.ok(mergedC1.tags.includes('power') && mergedC1.tags.includes('buck'));

  const keptC2 = applied.nextCurios.find((c) => c.id === 'c2');
  assert.equal(keptC2.lore, 'Local detailed lore');
  assert.ok(applied.nextCurios.some((c) => c.id === 'c3'));
});

test('Obsidian Markdown ZIP bridge round-trips YAML frontmatter and [[wikilinks]]', async () => {
  const sectors = [{ id: 's1', name: 'Physics', icon: '⚡', color: 'cyan' }];
  const curios = [
    {
      id: 'c1',
      title: 'Torque',
      sectorId: 's1',
      template: 'study',
      rarity: 'rare',
      status: 'repaired',
      drillable: true,
      easeFactor: 2.6,
      intervalDays: 8,
      lore: 'Rotational effect of a force. Related to [[Angular Momentum]].',
      examSpec: 'tau = F * d',
      negativeTrap: 'Must use perpendicular distance',
      tags: ['mechanics'],
      linkedIds: ['c2'],
    },
    {
      id: 'c2',
      title: 'Angular Momentum',
      sectorId: 's1',
      template: 'study',
      rarity: 'common',
      status: 'corrupted',
      drillable: true,
      easeFactor: 2.5,
      intervalDays: 0,
      lore: 'Conserved when net external torque is zero.',
      examSpec: 'L = I * omega',
      negativeTrap: '',
      tags: ['mechanics'],
      linkedIds: ['c1'],
    },
  ];

  const md = curioToMarkdown(curios[0], 'Physics', new Map([['c2', 'Angular Momentum']]));
  assert.match(md, /ease: 2.6/);
  assert.match(md, /\[\[Angular Momentum\]\]/);
  const back = markdownToCurio(md, 'Torque.md');
  assert.equal(back.subjectName, 'Physics');
  assert.equal(back.curio.easeFactor, 2.6);
  assert.equal(back.curio.intervalDays, 8);
  assert.deepEqual(back.curio.tags, ['mechanics']);
  assert.ok(back.wikiTitles.includes('Angular Momentum'));

  const zipBytes = await exportCuriosToMarkdownZip({ curios, sectors });
  assert.ok(zipBytes.byteLength > 100);
  const importedPack = await importMarkdownZipOrEntries(zipBytes);
  assert.equal(importedPack.curios.length, 2);
  const impTorque = importedPack.curios.find((c) => c.title === 'Torque');
  const impAng = importedPack.curios.find((c) => c.title === 'Angular Momentum');
  assert.ok(impTorque.linkedIds.includes(impAng.id));
  assert.equal(impTorque.examSpec, 'tau = F * d');
});

test('offlineQueue coalesces duplicates, replays chronologically on reconnect, and stops safely on error', async () => {
  let online = false;
  const rows = [];
  let seq = 1;
  const memStorage = {
    async list() { return [...rows].sort((a, b) => a.seq - b.seq); },
    async put(entry) {
      if (entry.seq) {
        const i = rows.findIndex((r) => r.seq === entry.seq);
        if (i >= 0) { rows[i] = { ...entry }; return entry.seq; }
      }
      const next = { ...entry, seq: seq++ };
      rows.push(next);
      return next.seq;
    },
    async remove(targetSeq) {
      const i = rows.findIndex((r) => r.seq === targetSeq);
      if (i >= 0) rows.splice(i, 1);
    },
    async clear() { rows.length = 0; },
  };

  const states = [];
  const q = createOfflineQueue({
    storage: memStorage,
    isOnline: () => online,
    onState: (s) => states.push(s),
  });

  await q.enqueue({ op: 'save', entity: 'curios', entityId: 'c1', payload: { title: 'v1', geminiApiKey: 'BAD' }, ts: 10 });
  await q.enqueue({ op: 'save', entity: 'curios', entityId: 'c1', payload: { title: 'v2' }, ts: 20 });
  await q.enqueue({ op: 'save', entity: 'inventory', entityId: 'p1', payload: { name: '608ZZ Bearing' }, ts: 30 });
  assert.equal((await q.list()).length, 2); // coalesced c1 save

  const replayed = [];
  let failSecond = true;
  q.setExecutor(async (item) => {
    if (failSecond && item.entityId === 'p1') throw new Error('network dropped');
    replayed.push(`${item.entity}:${item.entityId}:${item.payload?.title || item.payload?.name}`);
  });

  // Still offline -> does nothing
  const offRes = await q.flush();
  assert.equal(offRes.flushed, 0);
  assert.equal(offRes.remaining, 2);

  // Back online -> replays c1, fails on p1 and retains p1
  online = true;
  const partialRes = await q.flush();
  assert.equal(partialRes.flushed, 1);
  assert.equal(partialRes.remaining, 1);
  assert.deepEqual(replayed, ['curios:c1:v2']);

  // Network stabilizes -> replays remaining p1
  failSecond = false;
  const doneRes = await q.flush();
  assert.equal(doneRes.flushed, 1);
  assert.equal(doneRes.remaining, 0);
  assert.deepEqual(replayed, ['curios:c1:v2', 'inventory:p1:608ZZ Bearing']);
  assert.equal(JSON.stringify(states).includes('BAD'), false);
});
