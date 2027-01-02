import React, { useState } from 'react';
import { connectGoogleCalendar, createEvent } from '../../services/googleCalendar.js';
import { vaultActions } from '../../store/vaultStore.js';

function toLocalDateTimeInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fromLocalDateTimeInput(val, fallbackIso) {
  if (!val) return fallbackIso;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? fallbackIso : d.toISOString();
}

export function CalendarProposalCard({ proposal }) {
  const [summary, setSummary] = useState(proposal?.summary || '');
  const [start, setStart] = useState(toLocalDateTimeInput(proposal?.start));
  const [end, setEnd] = useState(toLocalDateTimeInput(proposal?.end));
  const [location, setLocation] = useState(proposal?.location || '');
  const [description, setDescription] = useState(proposal?.description || '');
  const [status, setStatus] = useState('pending'); // pending | saving | added | dismissed | expired | error
  const [errorMsg, setErrorMsg] = useState('');
  const [createdLink, setCreatedLink] = useState('');

  const handleConfirm = async (reconnectFirst = false) => {
    setErrorMsg('');
    setStatus('saving');
    try {
      if (reconnectFirst) {
        await connectGoogleCalendar({ readOnly: false });
      }
      const res = await createEvent({
        summary: summary.trim(),
        start: fromLocalDateTimeInput(start, proposal?.start),
        end: fromLocalDateTimeInput(end, proposal?.end),
        location: location.trim(),
        description: description.trim(),
        timeZone: proposal?.timeZone,
      });
      if (res.ok) {
        setStatus('added');
        setCreatedLink(res.event?.htmlLink || '');
        vaultActions.toast(`Added "${summary.trim()}" to Google Calendar.`, 'success');
      } else if (res.status === 'CALENDAR_TOKEN_EXPIRED' || res.status === 'NOT_CONNECTED') {
        setStatus('expired');
        setErrorMsg(res.message || 'Calendar token expired.');
      } else {
        setStatus('error');
        setErrorMsg(res.message || 'Could not add calendar event.');
      }
    } catch (err) {
      setStatus('error');
      setErrorMsg(err?.message || 'Google Calendar action failed.');
    }
  };

  if (status === 'dismissed') {
    return (
      <div className="mt-2 px-2.5 py-1.5 rounded-xl bg-abyss/80 border border-slate-700 text-[10px] font-mono text-slate-400">
        Calendar proposal dismissed: <span className="text-slate-300">{summary || proposal?.summary}</span>
      </div>
    );
  }

  if (status === 'added') {
    return (
      <div className="mt-2 p-2.5 rounded-xl bg-emerald-950/35 border border-emerald-500/45 text-[11px] font-mono text-emerald-200 flex items-center justify-between gap-2 flex-wrap">
        <span>✓ Event added: <strong>{summary}</strong></span>
        {createdLink && (
          <a href={createdLink} target="_blank" rel="noreferrer" className="text-cyan-300 hover:underline text-[10px]">
            Open in Calendar ↗
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="mt-2 p-3 rounded-xl bg-abyss/95 border border-cyan-500/45 space-y-2 text-[11px] font-mono">
      <div className="flex items-center justify-between gap-2">
        <span className="hud-label !text-cyan-300 !text-[9px]">Calendar Confirmation Gate</span>
        <span className="text-[9px] text-amber-300">Not saved yet</span>
      </div>
      <div className="space-y-1.5">
        <input
          aria-label="Event title"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Event title"
          className="input-hud !py-1 !px-2 !text-xs font-sans"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <label className="space-y-0.5">
            <span className="text-[9px] text-slate-400">Start</span>
            <input
              type="datetime-local"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className="input-hud !py-1 !px-2 !text-[10px]"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-[9px] text-slate-400">End</span>
            <input
              type="datetime-local"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              className="input-hud !py-1 !px-2 !text-[10px]"
            />
          </label>
        </div>
        <input
          aria-label="Event location"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="Location (optional)"
          className="input-hud !py-1 !px-2 !text-[10px]"
        />
        <input
          aria-label="Event description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Notes (optional)"
          className="input-hud !py-1 !px-2 !text-[10px]"
        />
      </div>

      {errorMsg && (
        <div className="p-2 rounded-lg bg-rose-950/50 border border-rose-500/45 text-[10px] text-rose-200">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
        <button
          type="button"
          disabled={status === 'saving'}
          onClick={() => setStatus('dismissed')}
          className="btn !py-1 !px-2.5 !text-[10px] cursor-pointer"
        >
          Dismiss
        </button>
        {status === 'expired' ? (
          <button
            type="button"
            onClick={() => handleConfirm(true)}
            className="btn btn-gold !py-1 !px-2.5 !text-[10px] font-bold cursor-pointer"
          >
            Reconnect &amp; Retry
          </button>
        ) : (
          <button
            type="button"
            disabled={status === 'saving' || !summary.trim()}
            onClick={() => handleConfirm(false)}
            className="btn btn-primary !py-1 !px-2.5 !text-[10px] cursor-pointer"
          >
            {status === 'saving' ? 'Adding…' : 'Confirm & Add'}
          </button>
        )}
      </div>
    </div>
  );
}
