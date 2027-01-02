import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DESMOS_API_KEY_STORAGE_KEY,
  DESMOS_API_BASE_URL,
  buildDesmosScriptUrl,
  getDesmosApiKey,
  setDesmosApiKey,
  clearDesmosApiKey,
  loadDesmosApi,
  resetDesmosLoaderForTests,
} from '../src/services/desmosLoader.js';
import {
  DESMOS_THEME_STORAGE_KEY,
  desmosStore,
  desmosActions,
  loadDesmosTheme,
  saveDesmosTheme,
  normalizeDesmosPlotPayload,
} from '../src/store/desmosStore.js';
import { settingsStore } from '../src/services/settings.js';
import { HERTA_INTERACTION_TOOLS, executeHertaTool } from '../src/services/herta/tools.js';
import {
  toGeminiTools,
  toGeminiFunctionDeclarations,
  toOpenAiTools,
  toAnthropicTools,
} from '../src/services/llmAdapter.js';
import { checkToolSchemaParity } from '../src/lib/diagnostics.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => Object.fromEntries(map.entries()),
  };
}

function createMockDom({ onAppend } = {}) {
  const appended = [];
  const win = {};
  const doc = {
    head: {
      appendChild(el) {
        appended.push(el);
        if (onAppend) onAppend(el, win);
      },
    },
    createElement(tag) {
      const attrs = {};
      return {
        tagName: tag.toUpperCase(),
        async: false,
        src: '',
        attrs,
        removed: false,
        setAttribute(k, v) { attrs[k] = v; },
        remove() { this.removed = true; },
        onload: null,
        onerror: null,
      };
    },
  };
  return { doc, win, appended };
}

test('desmosLoader: buildDesmosScriptUrl encodes key and rejects missing keys', () => {
  assert.throws(
    () => buildDesmosScriptUrl(''),
    (err) => err.code === 'MISSING_DESMOS_API_KEY',
  );
  assert.throws(
    () => buildDesmosScriptUrl('   '),
    (err) => err.code === 'MISSING_DESMOS_API_KEY',
  );
  const url = buildDesmosScriptUrl(' test key+1/2=3 ');
  assert.equal(url, `${DESMOS_API_BASE_URL}?apiKey=test%20key%2B1%2F2%3D3`);
});

test('desmosLoader: key storage uses curio_desmos_api_key strictly', () => {
  assert.equal(DESMOS_API_KEY_STORAGE_KEY, 'curio_desmos_api_key');
  const storage = createMockStorage();
  assert.equal(getDesmosApiKey(storage), '');
  setDesmosApiKey('  my-personal-key  ', storage);
  assert.equal(getDesmosApiKey(storage), 'my-personal-key');
  assert.deepEqual(storage.dump(), { curio_desmos_api_key: 'my-personal-key' });
  clearDesmosApiKey(storage);
  assert.equal(getDesmosApiKey(storage), '');
  assert.deepEqual(storage.dump(), {});
});

test('desmosLoader: lazy-loads once, caches window.Desmos, and recovers after error', async () => {
  resetDesmosLoaderForTests();

  // Rejects when no key provided
  await assert.rejects(
    () => loadDesmosApi({ apiKey: '' }),
    (err) => err.code === 'MISSING_DESMOS_API_KEY',
  );

  // Recovers cleanly after network/script error so retries work
  const failing = createMockDom({
    onAppend(el) {
      queueMicrotask(() => el.onerror?.());
    },
  });
  await assert.rejects(
    () => loadDesmosApi({ apiKey: 'bad-key', doc: failing.doc, win: failing.win }),
    /Failed to load Desmos API v1\.12/,
  );
  assert.equal(failing.appended.length, 1);
  assert.equal(failing.appended[0].removed, true);

  // Deduplicates concurrent loads and caches resolved window.Desmos
  resetDesmosLoaderForTests();
  const fakeDesmos = { GraphingCalculator() {}, Calculator3D() {}, Geometry() {} };
  const okDom = createMockDom({
    onAppend(el, win) {
      queueMicrotask(() => {
        win.Desmos = fakeDesmos;
        el.onload?.();
      });
    },
  });

  const p1 = loadDesmosApi({ apiKey: 'demo+key', doc: okDom.doc, win: okDom.win });
  const p2 = loadDesmosApi({ apiKey: 'demo+key', doc: okDom.doc, win: okDom.win });
  const [d1, d2] = await Promise.all([p1, p2]);
  assert.equal(d1, fakeDesmos);
  assert.equal(d2, fakeDesmos);
  assert.equal(okDom.appended.length, 1);
  assert.equal(okDom.appended[0].attrs['data-desmos-api'], 'v1.12');
  assert.equal(okDom.appended[0].src, `${DESMOS_API_BASE_URL}?apiKey=demo%2Bkey`);

  // Cached window.Desmos returns immediately without injecting a second script
  const d3 = await loadDesmosApi({ apiKey: 'demo+key', doc: okDom.doc, win: okDom.win });
  assert.equal(d3, fakeDesmos);
  assert.equal(okDom.appended.length, 1);

  resetDesmosLoaderForTests();
});

test('plot_in_desmos maintains schema parity across Gemini, OpenAI, and Anthropic adapters', () => {
  const parity = checkToolSchemaParity();
  assert.equal(parity.match, true, parity.detail);

  const gem = toGeminiTools(HERTA_INTERACTION_TOOLS).find((t) => t.name === 'plot_in_desmos');
  const gemDecl = toGeminiFunctionDeclarations(HERTA_INTERACTION_TOOLS)[0].functionDeclarations
    .find((t) => t.name === 'plot_in_desmos');
  const oai = toOpenAiTools(HERTA_INTERACTION_TOOLS).find((t) => t.function.name === 'plot_in_desmos');
  const ant = toAnthropicTools(HERTA_INTERACTION_TOOLS).find((t) => t.name === 'plot_in_desmos');

  assert.ok(gem, 'Missing plot_in_desmos in Gemini interactions tools');
  assert.ok(gemDecl, 'Missing plot_in_desmos in Gemini functionDeclarations');
  assert.ok(oai, 'Missing plot_in_desmos in OpenAI tools');
  assert.ok(ant, 'Missing plot_in_desmos in Anthropic tools');

  for (const schema of [gem.parameters, gemDecl.parameters, oai.function.parameters, ant.input_schema]) {
    assert.deepEqual(Object.keys(schema.properties).sort(), ['bounds', 'degreeMode', 'expressions', 'mode']);
    assert.deepEqual(schema.required, ['expressions']);
    assert.deepEqual(schema.properties.mode.enum, ['2d', '3d']);
  }
});

test('executeHertaTool plot_in_desmos validates payloads and enqueues plots in desmosStore', async () => {
  const emptyRes = await executeHertaTool({ name: 'plot_in_desmos', args: { expressions: [] } });
  assert.equal(emptyRes.response.ok, false);

  const normInvalidBounds = normalizeDesmosPlotPayload({
    mode: '3d',
    expressions: [{ latex: 'z = x^2 + y^2', color: '#22d3ee' }, { latex: '   ' }],
    bounds: { left: 10, right: -10, bottom: 0, top: 5 },
    degreeMode: true,
  });
  assert.equal(normInvalidBounds.mode, '3d');
  assert.equal(normInvalidBounds.expressions.length, 1);
  assert.equal(normInvalidBounds.bounds, null);
  assert.equal(normInvalidBounds.degreeMode, true);

  let bridgePayload = null;
  const bridgeRes = await executeHertaTool(
    {
      name: 'plot_in_desmos',
      args: {
        mode: '2d',
        expressions: [{ id: 'c1', latex: 'y = \\sin(x)', color: '#8b5cf6' }],
        bounds: { left: -6.28, right: 6.28, bottom: -2, top: 2 },
        degreeMode: false,
      },
    },
    { plotInDesmos: (p) => { bridgePayload = p; } },
  );
  assert.equal(bridgeRes.response.ok, true);
  assert.equal(bridgeRes.response.plottedCount, 1);
  assert.deepEqual(bridgePayload.bounds, { left: -6.28, right: 6.28, bottom: -2, top: 2 });

  const storeRes = await executeHertaTool({
    name: 'plot_in_desmos',
    args: {
      mode: '2d',
      expressions: [{ latex: 'y = x^2 - 4' }],
      bounds: { left: -5, right: 5, bottom: -5, top: 10 },
    },
  });
  assert.equal(storeRes.response.ok, true);
  const queued = desmosStore.getState().pendingPlot;
  assert.ok(queued);
  assert.equal(queued.expressions[0].latex, 'y = x^2 - 4');
});

test('Desmos files enforce zero-iframe, destroy() cleanup, and local-only key safety', () => {
  const panel = read('src/components/DesmosPanel.jsx');
  const loader = read('src/services/desmosLoader.js');
  const presets = read('src/services/desmosPresetStorage.js');
  const sw = read('public/sw.js');

  assert.equal(/<iframe\b/i.test(panel), false, 'DesmosPanel must NOT use <iframe>');
  assert.ok(panel.includes('inst.destroy()'), 'DesmosPanel must call destroy() on cleanup');
  assert.equal(/from\s+['"][^'"]*(firebase|firestore|cloudSync)[^'"]*['"]/i.test(loader), false, 'desmosLoader must never import Firebase/Firestore');
  assert.equal(/from\s+['"][^'"]*(firebase|firestore|cloudSync)[^'"]*['"]/i.test(presets), false, 'desmosPresetStorage must never import Firebase/Firestore');
  assert.ok(sw.includes('desmos.com'), 'Service worker must bypass desmos.com');
});

test('desmosStore: independent Desmos Light/Dark theme persists without altering global settingsStore.theme', () => {
  assert.equal(DESMOS_THEME_STORAGE_KEY, 'curio.desmos.theme.v1');
  const storage = createMockStorage();
  assert.equal(loadDesmosTheme(storage), 'dark');
  assert.equal(saveDesmosTheme('light', storage), 'light');
  assert.equal(loadDesmosTheme(storage), 'light');
  assert.deepEqual(storage.dump(), { 'curio.desmos.theme.v1': 'light' });
  assert.equal(saveDesmosTheme('invalid-value', storage), 'dark');
  assert.equal(loadDesmosTheme(storage), 'dark');

  const beforeGlobalTheme = settingsStore.getState().theme;
  desmosActions.setDesmosTheme('light');
  assert.equal(desmosStore.getState().desmosTheme, 'light');
  assert.equal(settingsStore.getState().theme, beforeGlobalTheme);
  desmosActions.toggleDesmosTheme();
  assert.equal(desmosStore.getState().desmosTheme, 'dark');
  assert.equal(settingsStore.getState().theme, beforeGlobalTheme);
});

test('DesmosPanel exposes independent Light/Dark switcher and decouples from settingsStore.theme', () => {
  const panel = read('src/components/DesmosPanel.jsx');
  assert.ok(panel.includes('aria-label="Desmos color mode"'), 'Missing Desmos color mode group');
  assert.ok(panel.includes('☀ Light'), 'Missing Light mode button');
  assert.ok(panel.includes('☾ Dark'), 'Missing Dark mode button');
  assert.ok(panel.includes('data-desmos-theme={desmosTheme}'), 'Missing data-desmos-theme attribute');
  assert.equal(panel.includes('settingsStore'), false, 'DesmosPanel must not read global settingsStore.theme');
  assert.ok(panel.includes('invertedColors: isDesmosDark'), 'DesmosPanel must derive invertedColors solely from isDesmosDark');
});

test('index.css html.theme-daylight overrides Tailwind v4 surface/ink variables and keeps white ink on HALT', () => {
  const css = read('src/index.css');
  for (const token of [
    'html.theme-daylight,',
    'html[data-theme="daylight"]',
    '--color-void: var(--bg-inset);',
    '--color-abyss: var(--bg-sidebar);',
    '--color-slate-800: var(--border-subtle);',
    '--color-slate-900: #e2e8f0;',
    '--color-rose-950: #fee2e2;',
    'html.theme-daylight .hud-label',
    'html.theme-daylight .btn:hover',
    'html.theme-daylight .chip-active',
    'html.theme-daylight .bg-rose-700',
    '[data-desmos-canvas="true"][data-desmos-theme="light"]',
    '[data-desmos-canvas="true"][data-desmos-theme="dark"]',
  ]) {
    assert.ok(css.includes(token), `src/index.css missing required rule/token: ${token}`);
  }
  assert.equal(/html\.theme-daylight[^{]*\{[^}]*--color-white:/s.test(css), false, 'Must never remap --color-white in Daylight theme');
});
