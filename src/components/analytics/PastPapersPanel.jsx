import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { pastPaperStore, pastPaperActions } from '../../store/pastPaperStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { settingsStore } from '../../services/settings.js';
import {
  ERROR_CATEGORIES,
  predictGrade,
  computeSyllabusCoverage,
} from '../../lib/pastPaperModel.js';

export function PastPapersPanel({ subMode = 'papers' }) {
  const isDaylight = useStore(settingsStore, (s) => (s.theme || 'default') === 'daylight');
  const papers = useStore(pastPaperStore, (s) => s.papers);
  const syllabus = useStore(pastPaperStore, (s) => s.syllabus);
  const boundaries = useStore(pastPaperStore, (s) => s.boundaries);
  const curios = useStore(vaultStore, (s) => s.curios);

  // Paper form
  const [form, setForm] = useState({
    subject: 'Physics',
    paperCode: '',
    rawScore: '',
    maxMarks: '80',
    timeTakenMin: '75',
    Careless: '0',
    Forgotten: '0',
    Unlearned: '0',
    tags: '',
    notes: '',
  });
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [editingBoundaries, setEditingBoundaries] = useState(false);
  const [boundaryDraft, setBoundaryDraft] = useState(
    () => (boundaries.default || []).map((r) => `${r.grade}:${r.minPct}`).join(', '),
  );

  // Syllabus form
  const [sylForm, setSylForm] = useState({ subject: 'Physics', chapter: '', keyword: '' });

  const subjects = useMemo(() => {
    const set = new Set(['All']);
    papers.forEach((p) => set.add(p.subject));
    return Array.from(set);
  }, [papers]);

  const filteredPapers = useMemo(
    () => (subjectFilter === 'All' ? papers : papers.filter((p) => p.subject === subjectFilter)),
    [papers, subjectFilter],
  );

  // Trend points (chronological)
  const trendData = useMemo(() => {
    const rows = [...filteredPapers].sort((a, b) => a.loggedAt - b.loggedAt).slice(-12);
    if (rows.length < 2) return null;
    const W = 520;
    const H = 120;
    const pad = 20;
    const pts = rows.map((p, i) => {
      const x = pad + (i / (rows.length - 1)) * (W - pad * 2);
      const y = H - pad - (Math.max(0, Math.min(100, p.pct)) / 100) * (H - pad * 2);
      return { x, y, p };
    });
    return { W, H, pad, pts, polyline: pts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ') };
  }, [filteredPapers]);

  const coverage = useMemo(
    () => computeSyllabusCoverage(syllabus, curios, papers),
    [syllabus, curios, papers],
  );

  const savePaper = (e) => {
    e.preventDefault();
    if (!form.paperCode.trim() || !form.rawScore) return;
    pastPaperActions.addPaper({
      subject: form.subject,
      paperCode: form.paperCode,
      rawScore: Number(form.rawScore),
      maxMarks: Number(form.maxMarks) || 100,
      timeTakenMin: Number(form.timeTakenMin) || 0,
      errors: {
        Careless: Number(form.Careless) || 0,
        Forgotten: Number(form.Forgotten) || 0,
        Unlearned: Number(form.Unlearned) || 0,
      },
      tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      notes: form.notes,
    });
    setForm({ ...form, paperCode: '', rawScore: '', Careless: '0', Forgotten: '0', Unlearned: '0', tags: '', notes: '' });
    vaultActions.toast('Past paper logged.', 'success');
  };

  const saveBoundaryTable = () => {
    const parsed = boundaryDraft
      .split(',')
      .map((pair) => {
        const [grade, min] = pair.split(':').map((s) => s.trim());
        return grade ? { grade, minPct: Number(min) } : null;
      })
      .filter((r) => r && Number.isFinite(r.minPct));
    if (parsed.length === 0) return;
    pastPaperActions.setSubjectBoundaries(subjectFilter === 'All' ? 'default' : subjectFilter, parsed);
    setEditingBoundaries(false);
    vaultActions.toast('Updated grade boundaries (approximation).', 'success');
  };

  if (subMode === 'syllabus') {
    const blindSpots = coverage.filter((c) => c.status === 'blind-spot').length;
    const weakCount = coverage.filter((c) => c.status === 'weak').length;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div className="text-slate-300">
            Syllabus Coverage Heatmap —{' '}
            <span className="text-rose-300 font-bold">{blindSpots} blind spot{blindSpots === 1 ? '' : 's'} (0 Curios)</span>
            {' • '}
            <span className="text-amber-300">{weakCount} weak (&lt;50%)</span>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!sylForm.chapter.trim()) return;
            pastPaperActions.addSyllabusItem(sylForm);
            setSylForm({ ...sylForm, chapter: '', keyword: '' });
          }}
          className="p-3 rounded-xl bg-void/80 border border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-2"
        >
          <input
            value={sylForm.subject}
            onChange={(e) => setSylForm({ ...sylForm, subject: e.target.value })}
            placeholder="Subject (e.g. Physics)"
            className="input-hud text-xs"
          />
          <input
            required
            value={sylForm.chapter}
            onChange={(e) => setSylForm({ ...sylForm, chapter: e.target.value })}
            placeholder="Chapter (e.g. Electromagnetic Induction)"
            className="input-hud text-xs sm:col-span-2"
          />
          <div className="flex gap-2">
            <input
              value={sylForm.keyword}
              onChange={(e) => setSylForm({ ...sylForm, keyword: e.target.value })}
              placeholder="Match keyword"
              className="input-hud text-xs flex-1 min-w-0"
            />
            <button type="submit" className="btn btn-primary !text-xs shrink-0 cursor-pointer">+ Add</button>
          </div>
        </form>

        {coverage.length === 0 ? (
          <div className="p-6 rounded-xl bg-void/60 border border-dashed border-slate-700 text-center text-xs font-mono text-slate-400">
            No syllabus chapters yet. Add IGCSE chapters above to cross-reference against your Vault Curios &amp; Past Paper tags.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {coverage.map((c) => {
              const tone = c.status === 'blind-spot'
                ? 'border-rose-500/60 bg-rose-950/35 text-rose-100'
                : c.status === 'weak'
                  ? 'border-amber-500/50 bg-amber-950/30 text-amber-100'
                  : c.status === 'growing'
                    ? 'border-cyan-500/45 bg-cyan-950/25 text-cyan-100'
                    : 'border-emerald-500/50 bg-emerald-950/25 text-emerald-100';
              return (
                <div key={c.id} className={`p-3 rounded-xl border space-y-1.5 ${tone}`}>
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-start gap-2 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={c.done}
                        onChange={() => pastPaperActions.toggleSyllabusDone(c.id)}
                        className="mt-0.5 accent-emerald-400"
                      />
                      <span className="min-w-0">
                        <span className="block text-[10px] font-mono opacity-80">{c.subject}</span>
                        <span className={`block text-xs font-bold ${c.done ? 'line-through opacity-75' : ''}`}>{c.chapter}</span>
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => pastPaperActions.deleteSyllabusItem(c.id)}
                      className="text-[10px] opacity-60 hover:opacity-100 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                    <span className="px-1.5 py-0.5 rounded bg-black/30">
                      {c.curioCount} Curio{c.curioCount === 1 ? '' : 's'}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-black/30">
                      Mastery {c.masteryPct}%
                    </span>
                    {c.paperHits > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-black/30">{c.paperHits} paper{c.paperHits === 1 ? '' : 's'}</span>
                    )}
                    {c.status === 'blind-spot' && (
                      <span className="font-bold text-rose-300">BLIND SPOT</span>
                    )}
                  </div>
                  <div className="h-1.5 rounded-full bg-black/40 overflow-hidden">
                    <div
                      className={`h-full ${c.status === 'blind-spot' ? 'bg-rose-500/40' : c.status === 'weak' ? 'bg-amber-400' : c.status === 'growing' ? 'bg-cyan-400' : 'bg-emerald-400'}`}
                      style={{ width: `${c.curioCount === 0 ? 4 : c.masteryPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {subjects.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSubjectFilter(s)}
              className={`px-2 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${subjectFilter === s ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}
            >
              {s}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            const key = subjectFilter === 'All' ? 'default' : subjectFilter;
            const rows = boundaries[key] || boundaries.default || [];
            setBoundaryDraft(rows.map((r) => `${r.grade}:${r.minPct}`).join(', '));
            setEditingBoundaries((v) => !v);
          }}
          className="btn !py-1 !text-[11px] cursor-pointer"
        >
          ⚙ Grade Boundaries
        </button>
      </div>

      {editingBoundaries && (
        <div className="p-3 rounded-xl bg-void/90 border border-amber-500/40 space-y-2 text-xs">
          <div className="text-[11px] font-mono text-amber-200">
            User-configured grade-boundary approximation for <strong>{subjectFilter === 'All' ? 'Default' : subjectFilter}</strong> (format: <code>A*:80, A:70, ...</code>)
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={boundaryDraft}
              onChange={(e) => setBoundaryDraft(e.target.value)}
              className="input-hud font-mono text-xs flex-1 min-w-[240px]"
            />
            <button type="button" onClick={saveBoundaryTable} className="btn btn-primary !text-xs cursor-pointer">Save</button>
          </div>
        </div>
      )}

      <form onSubmit={savePaper} className="p-3 rounded-xl bg-void/80 border border-slate-800 space-y-2">
        <div className="text-[11px] font-mono font-bold text-cyan-300">Log Past Paper Attempt</div>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
          <input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Subject" className="input-hud text-xs" />
          <input required value={form.paperCode} onChange={(e) => setForm({ ...form, paperCode: e.target.value })} placeholder="0625/42 M/J 2025" className="input-hud text-xs col-span-2" />
          <input required type="number" min="0" step="0.5" value={form.rawScore} onChange={(e) => setForm({ ...form, rawScore: e.target.value })} placeholder="Score" className="input-hud text-xs font-mono" />
          <input required type="number" min="1" value={form.maxMarks} onChange={(e) => setForm({ ...form, maxMarks: e.target.value })} placeholder="Max" className="input-hud text-xs font-mono" />
          <input type="number" min="0" value={form.timeTakenMin} onChange={(e) => setForm({ ...form, timeTakenMin: e.target.value })} placeholder="Min" className="input-hud text-xs font-mono" />
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 items-center">
          {ERROR_CATEGORIES.map((cat) => (
            <label key={cat} className="flex flex-col gap-0.5 text-[10px] font-mono text-slate-400">
              <span>{cat} marks</span>
              <input
                type="number"
                min="0"
                value={form[cat]}
                onChange={(e) => setForm({ ...form, [cat]: e.target.value })}
                className="input-hud text-xs font-mono !py-1"
              />
            </label>
          ))}
          <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="chapter tags (csv)" className="input-hud text-xs col-span-2" />
          <button type="submit" className="btn btn-primary !text-xs cursor-pointer h-9 self-end">+ Log Paper</button>
        </div>
        <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Notes / examiner report takeaway (optional)" className="input-hud text-xs" />
      </form>

      {trendData && (
        <div className="p-3 rounded-xl bg-void/80 border border-slate-800 space-y-1.5 overflow-x-auto max-w-full">
          <div className="text-[11px] font-mono text-slate-400">Score Trend (%) — {subjectFilter}</div>
          <svg viewBox={`0 0 ${trendData.W} ${trendData.H}`} className="w-full min-w-[320px] max-w-2xl h-32">
            {[0, 50, 80, 100].map((v) => {
              const y = trendData.H - trendData.pad - (v / 100) * (trendData.H - trendData.pad * 2);
              return (
                <g key={v}>
                  <line x1={trendData.pad} y1={y} x2={trendData.W - trendData.pad} y2={y} stroke={isDaylight ? '#cbd5e1' : 'rgba(148,163,184,0.18)'} strokeDasharray="3 3" />
                  <text x={4} y={y + 3} fontSize="9" fill={isDaylight ? '#475569' : '#94a3b8'} fontFamily="monospace">{v}%</text>
                </g>
              );
            })}
            <polyline fill="none" stroke={isDaylight ? '#4f46e5' : '#22d3ee'} strokeWidth="2.5" points={trendData.polyline} />
            {trendData.pts.map((pt, idx) => (
              <g key={pt.p.id || idx}>
                <circle cx={pt.x} cy={pt.y} r="4" fill={isDaylight ? '#4f46e5' : '#8b5cf6'} stroke="#fff" strokeWidth="1.2" />
                <text x={pt.x} y={pt.y - 8} textAnchor="middle" fontSize="9" fill={isDaylight ? '#0f172a' : '#e2e8f0'} fontFamily="monospace">
                  {Math.round(pt.p.pct)}%
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}

      <div className="overflow-x-auto max-w-full rounded-xl border border-slate-800">
        <table className="w-full min-w-[640px] text-xs font-mono">
          <thead className="bg-void text-slate-400">
            <tr>
              <th className="px-3 py-2 text-left">Subject</th>
              <th className="px-3 py-2 text-left">Paper</th>
              <th className="px-3 py-2 text-right">Score</th>
              <th className="px-3 py-2 text-center">Est. Grade*</th>
              <th className="px-3 py-2 text-left">Errors (C/F/U)</th>
              <th className="px-3 py-2 text-right">Time</th>
              <th className="px-3 py-2 text-right" />
            </tr>
          </thead>
          <tbody>
            {filteredPapers.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-500">
                  No past papers logged yet.
                </td>
              </tr>
            ) : filteredPapers.map((p) => {
              const estGrade = predictGrade(p.pct, p.subject, boundaries);
              return (
                <tr key={p.id} className="border-t border-slate-800/80 hover:bg-white/5">
                  <td className="px-3 py-2 text-cyan-300">{p.subject}</td>
                  <td className="px-3 py-2 text-white">
                    {p.paperCode}
                    {p.tags?.length > 0 && <div className="text-[9px] text-slate-400">#{p.tags.join(' #')}</div>}
                  </td>
                  <td className="px-3 py-2 text-right text-slate-200">{p.rawScore}/{p.maxMarks} ({p.pct}%)</td>
                  <td className="px-3 py-2 text-center">
                    <span className="px-1.5 py-0.5 rounded bg-violet-600/25 border border-violet-400/45 text-violet-100 font-bold">
                      {estGrade}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-slate-300">
                    <span className="text-amber-300">{p.errors.Careless}</span>/
                    <span className="text-cyan-300">{p.errors.Forgotten}</span>/
                    <span className="text-rose-300">{p.errors.Unlearned}</span>
                  </td>
                  <td className="px-3 py-2 text-right text-slate-400">{p.timeTakenMin}m</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => pastPaperActions.deletePaper(p.id)}
                      className="text-rose-300 hover:underline cursor-pointer"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] font-mono text-slate-500">
        *Estimated grades are user-configured approximations, not official Cambridge grade thresholds.
      </p>
    </div>
  );
}
