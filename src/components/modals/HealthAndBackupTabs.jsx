import React, { useRef, useState } from 'react';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { focusStore, focusActions } from '../../store/focusStore.js';
import { diffStore } from '../../store/diffStore.js';
import { inventoryStore, inventoryActions } from '../../store/inventoryStore.js';
import { dfmStore, dfmActions } from '../../store/dfmStore.js';
import { spoolStore, spoolActions } from '../../store/spoolStore.js';
import { macroStore, macroActions } from '../../store/macroStore.js';
import { pastPaperStore, pastPaperActions } from '../../store/pastPaperStore.js';
import { formulaStore, formulaActions } from '../../store/formulaStore.js';
import { slashMacroStore, slashMacroActions } from '../../store/slashMacroStore.js';
import { objectivesStore, objectivesActions } from '../../store/objectivesStore.js';
import { kanbanStore, kanbanActions } from '../../store/kanbanStore.js';
import { reviewLogStore, reviewLogActions } from '../../store/reviewLogStore.js';
import { inboxStore, inboxActions } from '../../store/inboxStore.js';
import { shortcutStore, shortcutActions } from '../../store/shortcutStore.js';
import { graphPrefsStore, graphPrefsActions } from '../../store/graphPrefsStore.js';
import { mqttStore } from '../../store/mqttStore.js';
import { offlineQueueStore } from '../../services/offlineQueue.js';
import { settingsStore, updateSettings } from '../../services/settings.js';
import { getCalendarStatus } from '../../services/googleCalendar.js';
import { CloudSync } from '../../services/cloudSync.js';
import { runSystemDiagnostics } from '../../lib/diagnostics.js';
import { buildFullWorkspaceSnapshot, analyzeSnapshotImport } from '../../lib/fullSnapshot.js';

function gatherSnapshotState() {
  const vs = vaultStore.getState();
  const ss = settingsStore.getState();
  return {
    curios: vs.curios,
    sectors: vs.sectors,
    queue: vs.queue,
    countdowns: vs.countdowns,
    profile: vs.profile,
    focusSessions: focusStore.getState().sessions,
    conceptDiffs: diffStore.getState().savedDiffs,
    partsBin: inventoryStore.getState().items,
    dfmLogs: dfmStore.getState().logs,
    spatialPins: dfmStore.getState().pins,
    nozzlePresets: dfmStore.getState().nozzlePresets,
    spools: spoolStore.getState().spools,
    trustedMacros: macroStore.getState().macros,
    pastPapers: pastPaperStore.getState().papers,
    syllabus: pastPaperStore.getState().syllabus,
    gradeBoundaries: pastPaperStore.getState().boundaries,
    customFormulas: formulaStore.getState().items,
    slashMacros: slashMacroStore.getState().customMacros,
    dailyObjectives: objectivesStore.getState(),
    kanban: kanbanStore.getState().cards,
    reviewLogs: reviewLogStore.getState().logs,
    scratchInbox: inboxStore.getState().items,
    theme: ss.theme || 'default',
    shortcutOverrides: shortcutStore.getState().overrides,
    graphPrefs: graphPrefsStore.getState().prefs,
    settings: ss,
  };
}

export function SystemHealthTab() {
  const [report, setReport] = useState(null);

  const runCheck = () => {
    const res = runSystemDiagnostics({
      cloudReady: Boolean(CloudSync.getStatus?.()?.ready),
      syncStatus: vaultStore.getState().syncStatus,
      offlinePendingCount: offlineQueueStore.getState().pendingCount,
      settings: settingsStore.getState(),
      calendarStatus: getCalendarStatus(),
      mqttState: mqttStore.getState(),
    });
    setReport(res);
  };

  return (
    <div className="space-y-3">
      <div className="p-3 rounded-xl bg-void border border-cyan-500/35 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <div className="font-bold text-white">Automated Self-Diagnostics</div>
          <div className="text-[10px] font-mono text-slate-400">
            Checks sync, queue, keys (never printed), Calendar TTL, 3-adapter tool parity, WebGL, Serial, PWA &amp; MQTT safety.
          </div>
        </div>
        <button type="button" onClick={runCheck} className="btn btn-primary !text-xs cursor-pointer">
          🩺 Run Diagnostics
        </button>
      </div>

      {report && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2 text-xs font-mono">
            <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-200">PASS {report.summary.pass}</span>
            <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200">WARN {report.summary.warn}</span>
            <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-200">FAIL {report.summary.fail}</span>
          </div>
          <div className="space-y-1.5">
            {report.checks.map((c) => {
              const badge = c.status === 'pass'
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40'
                : c.status === 'fail'
                  ? 'bg-rose-500/20 text-rose-200 border-rose-500/40'
                  : 'bg-amber-500/20 text-amber-200 border-amber-500/40';
              return (
                <div key={c.id} className="p-2.5 rounded-xl bg-void border border-slate-800 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white">{c.label}</div>
                    <div className="text-[10px] font-mono text-slate-400 break-words">{c.detail}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded border font-mono text-[10px] uppercase shrink-0 ${badge}`}>
                    {c.status}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function FullBackupTab() {
  const fileRef = useRef(null);
  const [pendingSnapshot, setPendingSnapshot] = useState(null);
  const [preview, setPreview] = useState(null);

  const downloadSnapshot = () => {
    const snap = buildFullWorkspaceSnapshot(gatherSnapshotState());
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `curio-terminal-v3-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    vaultActions.toast('Downloaded full workspace snapshot (API keys & tokens excluded).', 'success');
  };

  const handleFile = async (file) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const analysis = analyzeSnapshotImport(parsed, gatherSnapshotState());
      setPreview(analysis);
      setPendingSnapshot(analysis.ok ? parsed : null);
    } catch (err) {
      setPreview({ ok: false, error: err?.message || 'Invalid JSON file.', rows: [] });
      setPendingSnapshot(null);
    }
  };

  const confirmRestore = () => {
    if (!pendingSnapshot?.collections) return;
    const c = pendingSnapshot.collections;
    if (Array.isArray(c.curios) || Array.isArray(c.sectors)) {
      vaultActions.restoreFromBackup({
        curios: c.curios || [],
        sectors: c.sectors || [],
        queue: c.queue || [],
        countdowns: c.countdowns || [],
        profile: c.profile || undefined,
      });
    }
    if (Array.isArray(c.focusSessions)) focusActions.replaceAll(c.focusSessions);
    if (Array.isArray(c.dfmLogs)) dfmActions.replaceLogs(c.dfmLogs);
    if (Array.isArray(c.spatialPins)) dfmActions.replacePins(c.spatialPins);
    if (Array.isArray(c.nozzlePresets)) c.nozzlePresets.forEach((p) => dfmActions.saveNozzlePreset(p));
    if (Array.isArray(c.spools)) spoolActions.replaceSpools(c.spools);
    if (Array.isArray(c.trustedMacros)) macroActions.replaceAll(c.trustedMacros);
    if (Array.isArray(c.pastPapers)) pastPaperActions.replacePapers(c.pastPapers);
    if (Array.isArray(c.syllabus)) pastPaperActions.replaceSyllabus(c.syllabus);
    if (c.gradeBoundaries) pastPaperActions.replaceBoundaries(c.gradeBoundaries);
    if (Array.isArray(c.customFormulas)) formulaActions.replaceAll(c.customFormulas);
    if (Array.isArray(c.slashMacros)) slashMacroActions.replaceAll(c.slashMacros);
    if (c.dailyObjectives) objectivesActions.replaceAll(c.dailyObjectives);
    if (Array.isArray(c.kanban)) kanbanActions.replaceAll(c.kanban);
    if (Array.isArray(c.reviewLogs)) reviewLogActions.replaceAll(c.reviewLogs);
    if (Array.isArray(c.partsBin)) c.partsBin.forEach((item) => inventoryActions.addItem(item));
    if (Array.isArray(c.scratchInbox)) c.scratchInbox.forEach((item) => { if (item?.text) inboxActions.addItem({ text: item.text, source: item.source || 'restore' }); });
    if (c.shortcutOverrides) shortcutActions.replaceOverrides(c.shortcutOverrides);
    if (c.graphPrefs && typeof c.graphPrefs === 'object') graphPrefsActions.replaceFromBackup(c.graphPrefs);
    if (c.theme) updateSettings({ theme: c.theme });
    setPendingSnapshot(null);
    setPreview(null);
    vaultActions.toast('Full workspace snapshot restored (local API keys preserved).', 'success');
  };

  return (
    <div className="space-y-3">
      <div className="p-3 rounded-xl bg-amber-950/35 border border-amber-500/40 text-[11px] font-mono text-amber-100 leading-relaxed">
        <strong>Security Warning:</strong> API keys, MQTT passwords, OAuth access tokens, and raw base64 images are <strong>excluded by default</strong> from full snapshots. Re-enter credentials locally if moving to a new device.
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={downloadSnapshot} className="btn btn-primary !text-xs cursor-pointer">
          💾 Download Full Snapshot (.json)
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} className="btn !text-xs cursor-pointer">
          📂 Restore Snapshot (Dry-Run Preview)
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>

      {preview && !preview.ok && (
        <div className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/50 text-xs font-mono text-rose-200">
          {preview.error}
        </div>
      )}

      {preview && preview.ok && (
        <div className="space-y-2">
          <div className="text-[11px] font-mono text-cyan-300">
            Dry-Run Diff Preview — v{preview.version} {preview.exportedAt ? `(${preview.exportedAt.slice(0, 10)})` : ''}
          </div>
          <div className="overflow-x-auto max-h-56 border border-slate-800 rounded-xl">
            <table className="w-full min-w-[360px] text-xs font-mono">
              <thead className="bg-void text-slate-400 sticky top-0">
                <tr>
                  <th className="px-2.5 py-1.5 text-left">Collection</th>
                  <th className="px-2.5 py-1.5 text-right">Current</th>
                  <th className="px-2.5 py-1.5 text-right">Snapshot</th>
                  <th className="px-2.5 py-1.5 text-right">Δ</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.key} className="border-t border-slate-800/70">
                    <td className="px-2.5 py-1 text-slate-200">{r.label}</td>
                    <td className="px-2.5 py-1 text-right text-slate-400">{r.currentCount}</td>
                    <td className="px-2.5 py-1 text-right text-white">{r.incomingCount}</td>
                    <td className={`px-2.5 py-1 text-right font-bold ${r.delta > 0 ? 'text-emerald-300' : r.delta < 0 ? 'text-rose-300' : 'text-slate-500'}`}>
                      {r.delta > 0 ? `+${r.delta}` : r.delta}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setPreview(null); setPendingSnapshot(null); }} className="btn !text-xs cursor-pointer">
              Cancel
            </button>
            <button type="button" onClick={confirmRestore} className="btn btn-primary !text-xs cursor-pointer">
              Confirm Restore Snapshot
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
