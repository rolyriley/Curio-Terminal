import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { inventoryStore, inventoryActions } from '../../store/inventoryStore.js';
import { INVENTORY_CATEGORIES } from '../../services/inventory/inventoryModel.js';

export function PartsBinModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'parts-bin');
  const items = useStore(inventoryStore, (s) => s.items);
  const syncMode = useStore(inventoryStore, (s) => s.syncMode);

  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('bearings');
  const [qty, setQty] = useState(1);
  const [measuredDims, setMeasuredDims] = useState('');
  const [unitCostMYR, setUnitCostMYR] = useState(0);
  const [notes, setNotes] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (catFilter !== 'all' && it.category !== catFilter) return false;
      if (!q) return true;
      return [it.name, it.category, it.measuredDims, it.notes].join(' ').toLowerCase().includes(q);
    });
  }, [items, query, catFilter]);

  const totalValueMYR = useMemo(
    () => items.reduce((sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitCostMYR) || 0), 0),
    [items],
  );

  if (!open) return null;

  const handleAdd = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    inventoryActions.addItem({ name, category, qty, measuredDims, unitCostMYR, notes });
    setName('');
    setQty(1);
    setMeasuredDims('');
    setUnitCostMYR(0);
    setNotes('');
    vaultActions.toast('Part added to Parts Bin.', 'success');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Parts Bin and Salvage Inventory"
        className="glass-strong hud-corners rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="hud-label">Bench Inventory • {syncMode === 'cloud' ? 'Cloud Synced' : 'Local'}</span>
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <span>Parts Bin &amp; Salvage</span>
              <span className="text-xs font-mono text-emerald-300 font-normal">
                RM {totalValueMYR.toFixed(2)} ({items.length} SKUs)
              </span>
            </h2>
          </div>
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {/* Quick Add */}
          <form onSubmit={handleAdd} className="p-3 rounded-xl bg-void/75 border border-slate-800 space-y-2">
            <div className="hud-label">Add Part to Bench</div>
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 text-xs">
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. 608ZZ Bearing / AS5600" className="sm:col-span-2 input-hud !py-1.5" />
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="input-hud font-mono !py-1.5 capitalize">
                {INVENTORY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <input type="number" min={0} value={qty} onChange={(e) => setQty(Number(e.target.value))} placeholder="Qty" className="input-hud font-mono !py-1.5" />
              <input value={measuredDims} onChange={(e) => setMeasuredDims(e.target.value)} placeholder="Dims (mm)" className="input-hud font-mono !py-1.5" />
              <input type="number" step="0.01" min={0} value={unitCostMYR} onChange={(e) => setUnitCostMYR(Number(e.target.value))} placeholder="RM/unit" className="input-hud font-mono !py-1.5" />
            </div>
            <div className="flex gap-2">
              <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Source, torque/tolerance notes, bin label..." className="input-hud flex-1 !py-1.5 text-xs" />
              <button type="submit" className="btn btn-primary !py-1.5 cursor-pointer">+ Add Part</button>
            </div>
          </form>

          {/* Search & Category Pills */}
          <div className="space-y-2">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search owned bearings, motors, encoders, salvaged parts..." className="input-hud !py-1.5 text-xs" />
            <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
              <button type="button" onClick={() => setCatFilter('all')} className={`px-2 py-0.5 rounded-lg border cursor-pointer ${catFilter === 'all' ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}>
                all ({items.length})
              </button>
              {INVENTORY_CATEGORIES.map((cat) => {
                const cnt = items.filter((x) => x.category === cat).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCatFilter(cat)}
                    className={`px-2 py-0.5 rounded-lg border cursor-pointer capitalize ${catFilter === cat ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}
                  >
                    {cat} ({cnt})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Items Table */}
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs font-mono text-slate-500">
              No matching parts. Herta calls <code>search_inventory</code> to check here before suggesting purchases.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {filtered.map((it) => (
                <div key={it.id} className="p-3 rounded-xl bg-void/85 border border-slate-800 flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-white truncate">{it.name}</span>
                      <span className="px-1.5 py-0.2 rounded bg-violet-500/15 border border-violet-500/35 text-[9px] font-mono text-violet-200 uppercase">
                        {it.category}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 text-[10px] font-mono text-slate-400">
                      {it.measuredDims && <span className="text-cyan-300">{it.measuredDims}</span>}
                      <span>RM {Number(it.unitCostMYR || 0).toFixed(2)} ea</span>
                    </div>
                    {it.notes && <p className="text-[11px] text-slate-400 truncate">{it.notes}</p>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0 font-mono text-xs">
                    <button type="button" onClick={() => inventoryActions.adjustQty(it.id, -1)} className="btn !px-2 !py-0.5 cursor-pointer">−</button>
                    <span className="min-w-6 text-center text-white font-bold">{it.qty}</span>
                    <button type="button" onClick={() => inventoryActions.adjustQty(it.id, 1)} className="btn !px-2 !py-0.5 cursor-pointer">+</button>
                    <button type="button" onClick={() => inventoryActions.deleteItem(it.id)} aria-label={`Delete ${it.name}`} className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer ml-1">✕</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
