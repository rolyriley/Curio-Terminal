import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { memoryStore, memoryActions } from '../../store/memoryStore.js';
import {
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABELS,
  MAX_MEMORY_ITEMS,
  normalizeMemoryCategory,
} from '../../services/herta/memoryModel.js';

export function MemoryManagerModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'memory');
  const items = useStore(memoryStore, (s) => s.items);
  const autoLearnEnabled = useStore(memoryStore, (s) => s.autoLearnEnabled);
  const mode = useStore(memoryStore, (s) => s.mode);

  const [newCategory, setNewCategory] = useState('academics');
  const [newFact, setNewFact] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editFact, setEditFact] = useState('');
  const [editCategory, setEditCategory] = useState('general');

  if (!open) return null;

  const handleAdd = (e) => {
    e.preventDefault();
    if (!newFact.trim()) return;
    const res = memoryActions.saveMemory({
      fact: newFact,
      category: newCategory,
      source: 'manual',
    });
    if (res.ok) {
      setNewFact('');
      vaultActions.toast(res.action === 'updated' ? 'Updated matching memory fact.' : 'Memory saved.', 'success');
    } else {
      vaultActions.toast(res.error || 'Could not save memory.', 'warn');
    }
  };

  const startEdit = (item) => {
    setEditingId(item.id);
    setEditFact(item.fact);
    setEditCategory(normalizeMemoryCategory(item.category));
  };

  const handleSaveEdit = (e) => {
    e.preventDefault();
    if (!editingId || !editFact.trim()) return;
    const res = memoryActions.saveMemory({
      id: editingId,
      fact: editFact,
      category: editCategory,
      source: 'manual',
    });
    if (res.ok) {
      setEditingId(null);
      setEditFact('');
      vaultActions.toast('Memory updated.', 'success');
    }
  };

  const handleClearAll = () => {
    if (items.length === 0) return;
    vaultActions.openConfirm(
      'Clear All Memories?',
      `Permanently remove all ${items.length} saved facts from Herta's persistent memory?`,
      () => memoryActions.clearAll(),
    );
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Operator Memory Manager"
        className="glass-strong hud-corners rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 flex flex-wrap items-start justify-between gap-3 shrink-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="hud-label">Persistent User Context</span>
              <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                mode === 'cloud'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-amber-500/15 text-amber-200 border-amber-500/35'
              }`}>
                {mode === 'cloud' ? 'Firestore' : 'Local'}
              </span>
            </div>
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <span>Operator Memory</span>
              <span className="text-xs font-mono font-normal text-slate-400">
                {items.length} / {MAX_MEMORY_ITEMS} facts
              </span>
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => memoryActions.toggleAutoLearn()}
              className={`btn !py-1.5 !text-[11px] cursor-pointer ${
                autoLearnEnabled
                  ? '!border-emerald-400/50 !bg-emerald-500/15 !text-emerald-200'
                  : '!border-amber-400/50 !bg-amber-500/15 !text-amber-200'
              }`}
              title="Toggle whether Herta automatically saves durable facts during chat"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${autoLearnEnabled ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              {autoLearnEnabled ? 'Auto-Learn ON' : 'Auto-Learn Paused'}
            </button>
            <button
              type="button"
              onClick={() => vaultActions.setModal(null)}
              className="btn !px-2.5 !py-1.5 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Add Fact Form */}
        <form onSubmit={handleAdd} className="p-4 border-b border-slate-800/80 bg-void/50 flex flex-wrap gap-2 shrink-0">
          <select
            aria-label="Memory category"
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            className="input-hud !w-40 !py-1.5 !text-xs font-mono"
          >
            {MEMORY_CATEGORIES.map((c) => (
              <option key={c} value={c}>{MEMORY_CATEGORY_LABELS[c]}</option>
            ))}
          </select>
          <input
            value={newFact}
            onChange={(e) => setNewFact(e.target.value)}
            placeholder="Add a durable fact (e.g. Preparing for IGCSE Physics 0625, owns Bambu P1S)..."
            maxLength={300}
            className="input-hud flex-1 min-w-52 !py-1.5 !text-xs"
          />
          <button type="submit" disabled={!newFact.trim()} className="btn btn-primary !py-1.5 !px-3 cursor-pointer">
            + Add
          </button>
        </form>

        {/* Grouped Memory List */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {items.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-300">No memories stored yet.</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Add facts above or mention your subjects, hardware, printer, or study style in chat — Herta will remember them across all chats and devices.
              </p>
            </div>
          ) : (
            MEMORY_CATEGORIES.map((cat) => {
              const group = items.filter((x) => normalizeMemoryCategory(x.category) === cat);
              if (group.length === 0) return null;
              return (
                <section key={cat} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="hud-label">{MEMORY_CATEGORY_LABELS[cat]}</span>
                    <span className="text-[10px] font-mono text-slate-500">{group.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {group.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl bg-void/85 border border-slate-800 hover:border-violet-500/35 transition-colors"
                      >
                        {editingId === item.id ? (
                          <form onSubmit={handleSaveEdit} className="flex flex-wrap gap-2 items-center">
                            <select
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value)}
                              className="input-hud !w-36 !py-1 !text-[11px] font-mono"
                            >
                              {MEMORY_CATEGORIES.map((c) => (
                                <option key={c} value={c}>{MEMORY_CATEGORY_LABELS[c]}</option>
                              ))}
                            </select>
                            <input
                              value={editFact}
                              onChange={(e) => setEditFact(e.target.value)}
                              maxLength={300}
                              autoFocus
                              className="input-hud flex-1 min-w-44 !py-1 !text-xs"
                            />
                            <button type="submit" className="btn btn-primary !py-1 !px-2.5 !text-[10px] cursor-pointer">Save</button>
                            <button type="button" onClick={() => setEditingId(null)} className="btn !py-1 !px-2 !text-[10px] cursor-pointer">Cancel</button>
                          </form>
                        ) : (
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs text-slate-100 leading-relaxed break-words">{item.fact}</p>
                              <div className="text-[9px] font-mono text-slate-500">
                                {item.id} • {new Date(item.updatedAt).toLocaleDateString()}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => startEdit(item)}
                                title="Edit memory"
                                className="btn !px-2 !py-1 !text-[10px] cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => memoryActions.deleteMemory(item.id)}
                                title="Delete memory"
                                className="btn btn-danger !px-2 !py-1 !text-[10px] cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-slate-800 bg-void/70 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={items.length === 0}
            onClick={handleClearAll}
            className="btn btn-danger !py-1.5 !text-[11px] cursor-pointer"
          >
            Clear All
          </button>
          <button
            type="button"
            onClick={() => vaultActions.setModal(null)}
            className="btn !py-1.5 !px-4 !text-[11px] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
