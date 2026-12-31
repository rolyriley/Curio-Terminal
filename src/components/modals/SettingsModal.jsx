import React, { useEffect, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import {
  settingsStore, updateSettings, clearGeminiKey, DEFAULT_GEMINI_MODEL, GEMINI_MODEL_PRESETS, SETTINGS_STORAGE_KEY,
} from '../../services/settings.js';

function checkMqttUrlLocal(url) {
  const clean = String(url || '').trim();
  if (!clean) return { level: 'none', warning: '' };
  const isHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:';
  if (/^ws:\/\//i.test(clean)) {
    return isHttps
      ? { level: 'error', warning: 'Mixed-content block: insecure ws:// cannot connect from HTTPS (GitHub Pages). Use wss://<broker-host>:<port>/mqtt.' }
      : { level: 'warn', warning: 'Insecure ws:// works on local HTTP only; HTTPS GitHub Pages blocks it. Prefer wss://.' };
  }
  if (/^wss:\/\//i.test(clean)) return { level: 'ok', warning: '' };
  return { level: 'error', warning: 'Browser MQTT requires a WebSocket URL starting with wss:// (e.g. wss://broker.hivemq.com:8884/mqtt).' };
}

export function SettingsModal({ onTestGemini, onListModels, mqttUrlValidator }) {
  const open = useStore(vaultStore, (s) => s.modal === 'settings');
  const settings = useStore(settingsStore);

  const [tab, setTab] = useState('ai');
  const [showKey, setShowKey] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(DEFAULT_GEMINI_MODEL);
  const [mqttUrl, setMqttUrl] = useState('');
  const [mqttUser, setMqttUser] = useState('');
  const [mqttPass, setMqttPass] = useState('');
  const [mqttTopics, setMqttTopics] = useState('');
  const [mqttClientId, setMqttClientId] = useState('');
  const [autoConnect, setAutoConnect] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [liveModels, setLiveModels] = useState([]);

  useEffect(() => {
    if (!open) return;
    setApiKey(settings.geminiApiKey);
    setModel(settings.geminiModel);
    setMqttUrl(settings.mqtt.url);
    setMqttUser(settings.mqtt.username);
    setMqttPass(settings.mqtt.password);
    setMqttTopics(settings.mqtt.topics.join(', '));
    setMqttClientId(settings.mqtt.clientId);
    setAutoConnect(settings.mqtt.autoConnect);
    setTestResult(null);
    setLiveModels([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const urlCheck = mqttUrlValidator ? mqttUrlValidator(mqttUrl) : checkMqttUrlLocal(mqttUrl);

  const handleSave = (e) => {
    e.preventDefault();
    const topics = mqttTopics.split(',').map((t) => t.trim()).filter(Boolean);
    updateSettings({
      geminiApiKey: apiKey.trim(),
      geminiModel: model.trim() || DEFAULT_GEMINI_MODEL,
      mqtt: { url: mqttUrl.trim(), username: mqttUser, password: mqttPass, topics, clientId: mqttClientId.trim(), autoConnect },
    });
    vaultActions.toast('Settings saved to localStorage.', 'success');
    vaultActions.setModal(null);
  };

  const handleTest = async () => {
    if (!onTestGemini || !apiKey.trim()) return;
    setTesting(true);
    setTestResult(null);
    try {
      const reply = await onTestGemini(apiKey.trim(), model.trim() || DEFAULT_GEMINI_MODEL);
      setTestResult({ ok: true, text: reply });
    } catch (err) {
      setTestResult({ ok: false, text: err.message || 'Connection failed.' });
    } finally {
      setTesting(false);
    }
  };

  const handleFetchModels = async () => {
    if (!onListModels || !apiKey.trim()) return;
    setLoadingModels(true);
    setTestResult(null);
    try {
      const list = await onListModels(apiKey.trim());
      setLiveModels(list);
      setTestResult({ ok: true, text: `Fetched ${list.length} available Gemini models.` });
    } catch (err) {
      setTestResult({ ok: false, text: err.message || 'Could not list models.' });
    } finally {
      setLoadingModels(false);
    }
  };

  const modelChoices = liveModels.length > 0 ? liveModels : GEMINI_MODEL_PRESETS;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => vaultActions.setModal(null)}>
      <form onSubmit={handleSave} className="glass-strong hud-corners rounded-lg w-full max-w-lg p-5 space-y-4 animate-in max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b border-slate-400/15 pb-3">
          <div>
            <span className="hud-label">System Configuration</span>
            <h2 className="text-base font-bold text-white">Terminal Settings</h2>
          </div>
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <div className="grid grid-cols-2 gap-0.5 bg-void p-0.5 rounded-md border border-slate-400/15">
          <button type="button" onClick={() => setTab('ai')} className={`py-1.5 rounded-sm text-xs font-mono cursor-pointer ${tab === 'ai' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            ◈ Herta AI (BYOK)
          </button>
          <button type="button" onClick={() => setTab('mqtt')} className={`py-1.5 rounded-sm text-xs font-mono cursor-pointer ${tab === 'mqtt' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            📡 MQTT Bridge
          </button>
        </div>

        {tab === 'ai' ? (
          <div className="space-y-3">
            <div className="p-3 rounded-md bg-[#130f24]/85 border border-purple-400/28 text-[11px] text-purple-100 leading-relaxed">
              Your Gemini API key is stored <strong>strictly in browser localStorage</strong> (<code className="text-[#00f0ff]">{SETTINGS_STORAGE_KEY}</code>). It is never uploaded to Firebase or committed to Git.
            </div>
            <div>
              <label className="hud-label block mb-1">Gemini API Key</label>
              <div className="flex gap-1.5">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Enter your Gemini API key..."
                  className="input-hud font-mono flex-1"
                  autoComplete="off"
                />
                <button type="button" onClick={() => setShowKey((v) => !v)} className="btn cursor-pointer">{showKey ? 'Hide' : 'Show'}</button>
                <button type="button" onClick={() => { setApiKey(''); clearGeminiKey(); }} className="btn btn-danger cursor-pointer">Clear</button>
              </div>
            </div>
            <div>
              <label className="hud-label block mb-1">
                Model ID {liveModels.length > 0 && <span className="text-emerald-300 normal-case">(live from API)</span>}
              </label>
              <div className="flex flex-wrap gap-1 mb-2 max-h-24 overflow-y-auto">
                {modelChoices.map((p) => (
                  <button key={p} type="button" onClick={() => setModel(p)} className={`px-2 py-1 rounded-sm text-[10px] font-mono border cursor-pointer ${model === p ? 'chip-active' : 'bg-void border-slate-400/15 text-slate-400'}`}>
                    {p}
                  </button>
                ))}
              </div>
              <input value={model} onChange={(e) => setModel(e.target.value)} className="input-hud font-mono text-xs" placeholder={DEFAULT_GEMINI_MODEL} />
            </div>
            {(onTestGemini || onListModels) && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {onTestGemini && (
                    <button type="button" disabled={testing || !apiKey.trim()} onClick={handleTest} className="btn cursor-pointer">
                      {testing ? 'Testing...' : 'Test Gemini Connection'}
                    </button>
                  )}
                  {onListModels && (
                    <button type="button" disabled={loadingModels || !apiKey.trim()} onClick={handleFetchModels} className="btn cursor-pointer">
                      {loadingModels ? 'Fetching...' : 'Fetch Live Models'}
                    </button>
                  )}
                </div>
                {testResult && (
                  <p className={`text-xs font-mono p-2 rounded-md border break-words ${testResult.ok ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200' : 'bg-rose-950/40 border-rose-500/40 text-rose-200'}`}>
                    {testResult.text}
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="hud-label block mb-1">Broker WebSocket URL (wss://)</label>
              <input
                value={mqttUrl}
                onChange={(e) => setMqttUrl(e.target.value)}
                placeholder="wss://<broker-host>:8884/mqtt"
                className="input-hud font-mono text-xs"
              />
              {urlCheck.level === 'error' && (
                <p className="mt-1.5 text-[11px] font-mono text-rose-200 bg-rose-950/50 border border-rose-500/45 rounded-md p-2">
                  ⚠ {urlCheck.warning}
                </p>
              )}
              {urlCheck.level === 'warn' && (
                <p className="mt-1.5 text-[11px] font-mono text-[#f5c451] bg-[#1a1508]/80 border border-[#f5c451]/45 rounded-md p-2">
                  ⚠ {urlCheck.warning}
                </p>
              )}
              {urlCheck.level === 'ok' && (
                <p className="mt-1 text-[10px] font-mono text-emerald-300">✓ TLS WebSocket (HTTPS / GitHub Pages safe)</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="hud-label block mb-1">Username</label>
                <input value={mqttUser} onChange={(e) => setMqttUser(e.target.value)} className="input-hud font-mono text-xs" autoComplete="off" />
              </div>
              <div>
                <label className="hud-label block mb-1">Password</label>
                <input type="password" value={mqttPass} onChange={(e) => setMqttPass(e.target.value)} className="input-hud font-mono text-xs" autoComplete="off" />
              </div>
            </div>
            <div>
              <label className="hud-label block mb-1">Subscribed Topics (comma-separated)</label>
              <input value={mqttTopics} onChange={(e) => setMqttTopics(e.target.value)} placeholder="esp32/#, curio/telemetry/#" className="input-hud font-mono text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-2 items-end">
              <div>
                <label className="hud-label block mb-1">Client ID (optional)</label>
                <input value={mqttClientId} onChange={(e) => setMqttClientId(e.target.value)} placeholder="auto-generated" className="input-hud font-mono text-xs" />
              </div>
              <label className="flex items-center gap-2 text-xs font-mono text-slate-300 pb-2 cursor-pointer">
                <input type="checkbox" checked={autoConnect} onChange={(e) => setAutoConnect(e.target.checked)} />
                <span>Auto-connect on boot</span>
              </label>
            </div>
            <p className="text-[10px] text-slate-400">
              Credentials stay strictly in localStorage. Compatible with HiveMQ Cloud, EMQX Cloud, and TLS-wrapped Mosquitto WebSockets.
            </p>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-400/15">
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn cursor-pointer">Cancel</button>
          <button type="submit" className="btn btn-primary cursor-pointer">Save Settings</button>
        </div>
      </form>
    </div>
  );
}
