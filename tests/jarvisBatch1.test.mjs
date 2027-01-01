import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fuzzyScore, rankCommands } from '../src/lib/fuzzySearch.js';
import { resolveCurioStatusUpdate } from '../src/services/herta/curioQuery.js';
import { HERTA_DOCK_MODELS } from '../src/services/settings.js';
import { HERTA_INTERACTION_TOOLS } from '../src/services/herta/tools.js';
import { buildHertaSystemPrompt } from '../src/services/herta/persona.js';
import { isSpeechRecognitionSupported } from '../src/lib/speechInput.js';

test('fuzzyScore matches empty, exact, prefix, substring, and subsequence in priority order', () => {
  assert.deepEqual(fuzzyScore('', 'Knowledge Graph'), { match: true, score: 0 });
  assert.equal(fuzzyScore('xyz', 'Knowledge Graph').match, false);

  const exact = fuzzyScore('vault', 'Vault');
  const prefix = fuzzyScore('vault', 'Vault View');
  const sub = fuzzyScore('vault', 'Curio Vault');
  const seq = fuzzyScore('vt', 'Vault');

  assert.equal(exact.match, true);
  assert.equal(prefix.match, true);
  assert.equal(sub.match, true);
  assert.equal(seq.match, true);
  assert.ok(exact.score > prefix.score);
  assert.ok(prefix.score > sub.score);
  assert.ok(sub.score > seq.score);
});

test('rankCommands searches title, subtitle, and keywords and preserves tie order', () => {
  const items = [
    { id: '1', title: 'Knowledge Graph', subtitle: 'Node map', keywords: ['network'] },
    { id: '2', title: '3D Hologram Lab', subtitle: 'CAD STL viewer', keywords: ['mesh'] },
    { id: '3', title: 'Ohm Law', subtitle: 'Physics', keywords: ['voltage', 'circuits'] },
  ];
  assert.deepEqual(rankCommands(items, '').map((i) => i.id), ['1', '2', '3']);
  assert.deepEqual(rankCommands(items, 'hgl').map((i) => i.id), ['2']);
  assert.deepEqual(rankCommands(items, 'voltage').map((i) => i.id), ['3']);
  assert.deepEqual(rankCommands(items, 'cad').map((i) => i.id), ['2']);
});

test('resolveCurioStatusUpdate validates statuses and resolves by id or exact title', () => {
  const curios = [
    { id: 'c1', title: 'Buck Converter', status: 'corrupted' },
    { id: 'c2', title: 'PID Control', status: 'repaired' },
  ];

  const okById = resolveCurioStatusUpdate({ curios, id: 'c1', status: 'REPAIRED' });
  assert.equal(okById.ok, true);
  assert.equal(okById.nextStatus, 'repaired');
  assert.equal(okById.curio.id, 'c1');

  const okByTitle = resolveCurioStatusUpdate({ curios, id: 'pid control', status: 'CORRUPTED' });
  assert.equal(okByTitle.ok, true);
  assert.equal(okByTitle.nextStatus, 'corrupted');
  assert.equal(okByTitle.curio.id, 'c2');

  assert.equal(resolveCurioStatusUpdate({ curios, id: 'c1', status: 'ARCHIVE' }).ok, false);
  assert.equal(resolveCurioStatusUpdate({ curios, id: '', status: 'REPAIRED' }).ok, false);
  assert.equal(resolveCurioStatusUpdate({ curios, id: 'missing', status: 'REPAIRED' }).ok, false);
});

test('HERTA_DOCK_MODELS contains the three required models', () => {
  assert.deepEqual(HERTA_DOCK_MODELS, ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-neon']);
});

test('Herta declares read_curio and set_curio_status tools without importing mqttClient', () => {
  const names = HERTA_INTERACTION_TOOLS.map((t) => t.name);
  assert.ok(names.includes('read_curio'));
  assert.ok(names.includes('set_curio_status'));
  assert.ok(names.includes('get_curio'));
  assert.ok(names.includes('search_curios'));

  const setTool = HERTA_INTERACTION_TOOLS.find((t) => t.name === 'set_curio_status');
  assert.deepEqual(setTool.parameters.properties.status.enum, ['REPAIRED', 'CORRUPTED']);
  assert.deepEqual(setTool.parameters.required, ['id', 'status']);

  const toolsSrc = readFileSync(new URL('../src/services/herta/tools.js', import.meta.url), 'utf8');
  const codeOnly = toolsSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/mqttClient/.test(codeOnly), false);
});

test('buildHertaSystemPrompt documents read_curio and set_curio_status', () => {
  const prompt = buildHertaSystemPrompt({ sectors: [], curios: [] });
  assert.match(prompt, /read_curio/);
  assert.match(prompt, /set_curio_status/);
  assert.match(prompt, /get_curio/);
  assert.match(prompt, /search_curios/);
  assert.match(prompt, /NEVER claim you cannot see Curio contents/);
});

test('isSpeechRecognitionSupported returns false cleanly in Node environment', () => {
  assert.equal(isSpeechRecognitionSupported(), false);
});
