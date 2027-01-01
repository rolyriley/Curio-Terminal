import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeDependencyCascade, buildSynthesisChallengePrompt } from '../src/lib/graphIntel.js';
import { buildHertaSystemPrompt } from '../src/services/herta/persona.js';
import { sandboxStore, sandboxActions } from '../src/store/sandboxStore.js';
import { executeHertaTool } from '../src/services/herta/tools.js';

test('computeDependencyCascade highlights direct and transitive downstream nodes across subjects', () => {
  const links = [
    { source: 'newton2', target: 'newtons_law', kind: 'wiki' }, // newton2 depends on newtons_law
    { source: 'rocket', target: 'newton2', kind: 'wiki' },      // rocket depends on newton2
    { source: 'unrelated', target: 'other', kind: 'wiki' },
  ];
  const res = computeDependencyCascade('newtons_law', { links });
  assert.equal(res.depthById.get('newtons_law'), 0);
  assert.equal(res.depthById.get('newton2'), 1);
  assert.equal(res.depthById.get('rocket'), 2);
  assert.equal(res.depthById.has('unrelated'), false);
  assert.equal(res.maxDepth, 2);
  assert.equal(res.affectedIds.size, 3);
});

test('buildSynthesisChallengePrompt includes Lore and Exam Spec of 2-3 selected Curios', () => {
  const prompt = buildSynthesisChallengePrompt(
    [
      { id: 'a', title: 'Torque', sectorId: 's1', lore: 'Rotational analogue of force.', examSpec: 'tau = r F sin(theta)' },
      { id: 'b', title: 'PID Loop', sectorId: 's2', lore: 'Closed-loop feedback.', examSpec: 'u = Kp e + Ki int e + Kd de/dt' },
    ],
    [{ id: 's1', name: 'Physics' }, { id: 's2', name: 'Robotics' }],
  );
  assert.match(prompt, /Torque \(Physics\)/);
  assert.match(prompt, /PID Loop \(Robotics\)/);
  assert.match(prompt, /tau = r F sin\(theta\)/);
  assert.match(prompt, /Boss Fight/i);
});

test('buildHertaSystemPrompt injects Break My Model and disables auto-learn in Sandbox mode', () => {
  const prompt = buildHertaSystemPrompt({
    sectors: [],
    curios: [],
    breakMyModel: true,
    sandboxActive: true,
    autoLearnEnabled: true,
  });
  assert.match(prompt, /BREAK MY MODEL/);
  assert.match(prompt, /Hidden or unstated assumptions/i);
  assert.match(prompt, /ZERO-TRACE SANDBOX IS ACTIVE/);
});

test('Zero-Trace Sandbox stays RAM-only, blocks memory tool writes, and wipes cleanly on exit', async () => {
  const src = readFileSync(new URL('../src/store/sandboxStore.js', import.meta.url), 'utf8');
  const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/localStorage|CloudSync/.test(codeOnly), false);

  sandboxActions.enterSandbox();
  assert.equal(sandboxStore.getState().active, true);
  sandboxActions.setScratchpad('secret ephemeral note');
  sandboxActions.addTempCurio({ title: 'Temp Node' });
  assert.equal(sandboxStore.getState().tempCurios.length, 1);

  const memBlocked = await executeHertaTool({
    name: 'save_user_memory',
    args: { fact: 'Should not save', category: 'general' },
  });
  assert.equal(memBlocked.response.ok, false);
  assert.match(memBlocked.response.error, /Sandbox/i);

  sandboxActions.exitSandbox({ force: true });
  assert.equal(sandboxStore.getState().active, false);
  assert.equal(sandboxStore.getState().tempCurios.length, 0);
  assert.equal(sandboxStore.getState().scratchpad, '');
  assert.equal(sandboxStore.getState().messages.length, 0);
});
