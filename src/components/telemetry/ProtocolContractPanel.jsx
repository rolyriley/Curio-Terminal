import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { mqttStore, mqttActions } from '../../store/mqttStore.js';
import { vaultActions } from '../../store/vaultStore.js';
import {
  FIELD_TYPES,
  generateArduinoJsonV7Header,
  generateJsValidatorCode,
} from '../../lib/protocolContract.js';

function downloadText(content, filename, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ProtocolContractPanel() {
  const contract = useStore(mqttStore, (s) => s.protocolContract);
  const validateActive = useStore(mqttStore, (s) => s.contractValidationEnabled);
  const lastErrors = useStore(mqttStore, (s) => s.lastValidationErrors);

  const [open, setOpen] = useState(false);
  const [section, setSection] = useState('telemetry');
  const [previewLang, setPreviewLang] = useState('cpp');

  const cppHeader = useMemo(() => generateArduinoJsonV7Header(contract), [contract]);
  const jsValidator = useMemo(() => generateJsValidatorCode(contract), [contract]);

  const activeKey = section === 'telemetry' ? 'telemetryFields' : 'commandFields';
  const fields = contract[activeKey] || [];

  const updateFields = (nextFields) => {
    mqttActions.setProtocolContract({ ...contract, [activeKey]: nextFields });
  };

  const addField = () => {
    updateFields([...fields, { name: `field_${fields.length + 1}`, type: 'float', min: 0, max: 100, default: '0' }]);
  };

  const copyCode = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      vaultActions.toast(`Copied ${label} to clipboard.`, 'success');
    } catch {
      vaultActions.toast('Copy blocked — use Download instead.', 'warn');
    }
  };

  return (
    <div className="glass rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-left flex items-center gap-2 cursor-pointer"
        >
          <span className="text-cyan-300 font-mono text-xs">{open ? '▾' : '▸'}</span>
          <div>
            <span className="hud-label block">Firmware ↔ Web Schema</span>
            <span className="text-sm font-bold text-white">ESP32 Protocol Contract Generator (ArduinoJson v7)</span>
          </div>
        </button>
        <div className="flex items-center gap-2 text-[10px] font-mono">
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={validateActive}
              onChange={(e) => mqttActions.setContractValidationEnabled(e.target.checked)}
            />
            <span>Live Validate</span>
          </label>
          <button
            type="button"
            onClick={() => downloadText(cppHeader, 'curio_protocol.h', 'text/x-c++hdr')}
            className="btn !py-1 !px-2 !text-[10px] !border-cyan-500/40 !text-cyan-200 cursor-pointer"
          >
            ↓ curio_protocol.h
          </button>
        </div>
      </div>

      {lastErrors.length > 0 && validateActive && (
        <div className="p-2 rounded-lg bg-amber-950/45 border border-amber-500/45 text-[10px] font-mono text-amber-200">
          Contract violations on last payload: {lastErrors.slice(0, 4).join(' • ')}
        </div>
      )}

      {open && (
        <div className="space-y-3 pt-2 border-t border-slate-800 animate-in">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 bg-void p-0.5 rounded-lg border border-slate-800 text-[10px] font-mono">
              <button
                type="button"
                onClick={() => setSection('telemetry')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${section === 'telemetry' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}
              >
                Telemetry Fields ({contract.telemetryFields.length})
              </button>
              <button
                type="button"
                onClick={() => setSection('command')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${section === 'command' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}
              >
                Command Fields ({contract.commandFields.length})
              </button>
            </div>
            <button type="button" onClick={addField} className="btn !py-1 !px-2 !text-[10px] cursor-pointer">+ Add Field</button>
          </div>

          <div className="space-y-1.5">
            {fields.map((f, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center text-[10px] font-mono">
                <input
                  value={f.name}
                  onChange={(e) => updateFields(fields.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                  placeholder="field_name"
                  className="col-span-3 input-hud !py-1 !px-2 !text-[10px]"
                />
                <select
                  value={f.type}
                  onChange={(e) => updateFields(fields.map((x, i) => (i === idx ? { ...x, type: e.target.value } : x)))}
                  className="col-span-2 input-hud !py-1 !px-1 !text-[10px]"
                >
                  {FIELD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <input
                  value={f.min ?? ''}
                  onChange={(e) => updateFields(fields.map((x, i) => (i === idx ? { ...x, min: e.target.value === '' ? null : Number(e.target.value) } : x)))}
                  placeholder="min"
                  className="col-span-2 input-hud !py-1 !px-2 !text-[10px]"
                />
                <input
                  value={f.max ?? ''}
                  onChange={(e) => updateFields(fields.map((x, i) => (i === idx ? { ...x, max: e.target.value === '' ? null : Number(e.target.value) } : x)))}
                  placeholder="max"
                  className="col-span-2 input-hud !py-1 !px-2 !text-[10px]"
                />
                <input
                  value={f.default ?? ''}
                  onChange={(e) => updateFields(fields.map((x, i) => (i === idx ? { ...x, default: e.target.value } : x)))}
                  placeholder="default"
                  className="col-span-2 input-hud !py-1 !px-2 !text-[10px]"
                />
                <button
                  type="button"
                  onClick={() => updateFields(fields.filter((_, i) => i !== idx))}
                  className="col-span-1 btn btn-danger !py-1 !px-1 !text-[10px] cursor-pointer"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
              <div className="flex gap-1 bg-void p-0.5 rounded-lg border border-slate-800">
                <button type="button" onClick={() => setPreviewLang('cpp')} className={`px-2 py-0.5 rounded cursor-pointer ${previewLang === 'cpp' ? 'chip-active' : 'text-slate-400'}`}>
                  curio_protocol.h (ArduinoJson v7)
                </button>
                <button type="button" onClick={() => setPreviewLang('js')} className={`px-2 py-0.5 rounded cursor-pointer ${previewLang === 'js' ? 'chip-active' : 'text-slate-400'}`}>
                  curio_validator.js
                </button>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => copyCode(previewLang === 'cpp' ? cppHeader : jsValidator, previewLang === 'cpp' ? 'curio_protocol.h' : 'curio_validator.js')}
                  className="btn !py-0.5 !px-2 !text-[10px] cursor-pointer"
                >
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => downloadText(
                    previewLang === 'cpp' ? cppHeader : jsValidator,
                    previewLang === 'cpp' ? 'curio_protocol.h' : 'curio_validator.js',
                    previewLang === 'cpp' ? 'text/x-c++hdr' : 'application/javascript',
                  )}
                  className="btn !py-0.5 !px-2 !text-[10px] cursor-pointer"
                >
                  Download
                </button>
              </div>
            </div>
            <pre className="p-3 rounded-xl bg-void border border-slate-800 font-mono text-[10px] text-cyan-100 overflow-x-auto max-h-56 leading-relaxed">
              {previewLang === 'cpp' ? cppHeader : jsValidator}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
