import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { hertaActions } from '../../store/hertaStore.js';
import { updateSettings } from '../../services/settings.js';
import { tokenizeCode } from '../../lib/codeHighlight.js';

const STORAGE_KEY = 'curio.codeScratchpad.v1';

const TOKEN_CLASSES = {
  keyword: 'text-violet-300 font-semibold',
  string: 'text-emerald-300',
  comment: 'text-slate-500 italic',
  number: 'text-amber-300',
  macro: 'text-cyan-300',
  ident: 'text-slate-100',
  plain: 'text-slate-300',
};

function loadTabs() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch { /* ignore */ }
  return [
    { id: 'tab-cpp', label: 'esp32.ino', code: '// ESP32-S3 snippet\n#include <Arduino.h>\n\nvoid setup() {\n  Serial.begin(115200);\n}\n\nvoid loop() {\n  delay(100);\n}' },
    { id: 'tab-js', label: 'scratch.js', code: '// Quick JS test\nconst ratio = 10;\nconsole.log("Steps/deg:", (200 * 16 * ratio) / 360);' },
  ];
}

function saveTabs(tabs) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tabs));
  } catch { /* ignore */ }
}

export function CodeScratchpadModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'code-pad');
  const [tabs, setTabs] = useState(loadTabs);
  const [activeId, setActiveId] = useState(() => loadTabs()[0]?.id || 'tab-cpp');

  const activeTab = tabs.find((t) => t.id === activeId) || tabs[0];
  const tokens = useMemo(() => tokenizeCode(activeTab?.code || ''), [activeTab?.code]);

  if (!open || !activeTab) return null;

  const updateCode = (val) => {
    const next = tabs.map((t) => (t.id === activeTab.id ? { ...t, code: val } : t));
    setTabs(next);
    saveTabs(next);
  };

  const addTab = () => {
    const id = `tab-${Date.now()}`;
    const next = [...tabs, { id, label: `buf-${tabs.length + 1}.cpp`, code: '// New buffer\n' }];
    setTabs(next);
    setActiveId(id);
    saveTabs(next);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(activeTab.code);
      vaultActions.toast('Copied buffer to clipboard.', 'success');
    } catch {
      vaultActions.toast('Clipboard unavailable.', 'warn');
    }
  };

  const sendToHerta = () => {
    updateSettings({ ui: { dockOpen: true } });
    hertaActions.sendMessage(`Review this snippet (${activeTab.label}) for bugs, edge cases, and ESP32/JS improvements:\n\n\`\`\`\n${activeTab.code}\n\`\`\``);
    vaultActions.setModal(null);
  };

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Code Scratchpad"
        className="glass-strong hud-corners rounded-2xl w-full max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden border border-cyan-500/40"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3.5 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-void/90">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-mono font-bold text-cyan-300 mr-2">&lt;/&gt; Code Pad</span>
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveId(t.id)}
                className={`px-2 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${t.id === activeTab.id ? 'chip-active' : 'border-slate-800 text-slate-400'}`}
              >
                {t.label}
              </button>
            ))}
            <button type="button" onClick={addTab} className="btn !py-0.5 !px-2 !text-[11px] cursor-pointer">+</button>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={copyCode} className="btn !py-1 !text-[11px] cursor-pointer">Copy</button>
            <button type="button" onClick={() => updateCode('')} className="btn !py-1 !text-[11px] cursor-pointer">Clear</button>
            <button type="button" onClick={sendToHerta} className="btn btn-primary !py-1 !text-[11px] cursor-pointer">Send to Herta</button>
            <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !py-1 !px-2 !text-[11px] cursor-pointer">✕</button>
          </div>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-800 overflow-hidden">
          <textarea
            value={activeTab.code}
            onChange={(e) => updateCode(e.target.value)}
            spellCheck={false}
            className="w-full h-64 md:h-full min-h-[260px] p-3 bg-void text-slate-100 font-mono text-xs outline-none resize-none"
          />
          <pre className="w-full h-64 md:h-full min-h-[260px] p-3 bg-abyss font-mono text-xs overflow-auto m-0 leading-relaxed whitespace-pre-wrap break-words">
            {tokens.map((tok, i) => (
              <span key={i} className={TOKEN_CLASSES[tok.type] || 'text-slate-200'}>{tok.text}</span>
            ))}
          </pre>
        </div>
      </div>
    </div>
  );
}
