import React, { useEffect, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import {
  settingsStore,
  updateSettings,
  clearGeminiKey,
  clearOpenAiKey,
  clearAnthropicKey,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_FALLBACK_CHAIN,
  GEMINI_MODEL_PRESETS,
  OPENAI_MODEL_PRESETS,
  ANTHROPIC_MODEL_PRESETS,
  SETTINGS_STORAGE_KEY,
  PROVIDER_META,
  inferProviderForModel,
  isPaidProvider,
  isProviderConfigured,
} from '../../services/settings.js';
import {
  cooldownStore,
  clearModelCooldown,
  resetAllCooldowns,
  formatCooldownRemaining,
} from '../../services/llmCooldowns.js';
import {
  gcalStore,
  connectGoogleCalendar,
  disconnectGoogleCalendar,
} from '../../services/googleCalendar.js';
import { ESP32_S3_LED_REFERENCE } from '../../lib/deckBridge.js';
import { SystemHealthTab, FullBackupTab } from './HealthAndBackupTabs.jsx';
import {
  getDesmosApiKey,
  setDesmosApiKey,
  clearDesmosApiKey,
  DESMOS_API_KEY_STORAGE_KEY,
  DESMOS_PORTAL_URL,
} from '../../services/desmosLoader.js';

const OPENAI_URL_PRESETS = [
  { label: 'OpenAI', url: 'https://api.openai.com/v1' },
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { label: 'Ollama (Local)', url: 'http://localhost:11434/v1' },
];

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

export function SettingsModal({ onTestGemini, onTestOpenAi, onTestAnthropic, onListModels, mqttUrlValidator }) {
  const open = useStore(vaultStore, (s) => s.modal === 'settings');
  const settings = useStore(settingsStore);
  const cooldownState = useStore(cooldownStore);
  const gcalStatus = useStore(gcalStore);

  const [tab, setTab] = useState('ai');
  const [calBusy, setCalBusy] = useState(false);
  const [calError, setCalError] = useState('');
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showOpenAiKey, setShowOpenAiKey] = useState(false);
  const [showAnthropicKey, setShowAnthropicKey] = useState(false);
  const [showDesmosKey, setShowDesmosKey] = useState(false);

  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [openaiApiKey, setOpenaiApiKey] = useState('');
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState(DEFAULT_OPENAI_BASE_URL);
  const [openaiCustomModel, setOpenaiCustomModel] = useState('');
  const [anthropicApiKey, setAnthropicApiKey] = useState('');
  const [desmosApiKey, setDesmosApiKeyState] = useState('');
  const [model, setModel] = useState(DEFAULT_GEMINI_MODEL);

  const [failoverEnabled, setFailoverEnabled] = useState(true);
  const [allowPaidFailover, setAllowPaidFailover] = useState(false);
  const [fallbackChain, setFallbackChain] = useState([...DEFAULT_FALLBACK_CHAIN]);
  const [addChainModel, setAddChainModel] = useState('');

  const [mqttUrl, setMqttUrl] = useState('');
  const [mqttUser, setMqttUser] = useState('');
  const [mqttPass, setMqttPass] = useState('');
  const [mqttTopics, setMqttTopics] = useState('');
  const [mqttClientId, setMqttClientId] = useState('');
  const [autoConnect, setAutoConnect] = useState(false);

  const [localMqttUrl, setLocalMqttUrl] = useState('ws://100.64.0.1:9001/mqtt');
  const [localLlmBaseUrl, setLocalLlmBaseUrl] = useState('http://100.64.0.1:11434/v1');
  const [localLlmModel, setLocalLlmModel] = useState('qwen2.5-coder:7b');

  const [testingProvider, setTestingProvider] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [liveModels, setLiveModels] = useState([]);
  const [, setCooldownTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    setGeminiApiKey(settings.geminiApiKey);
    setOpenaiApiKey(settings.openaiApiKey);
    setOpenaiBaseUrl(settings.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL);
    setOpenaiCustomModel(settings.openaiCustomModel || '');
    setAnthropicApiKey(settings.anthropicApiKey);
    setDesmosApiKeyState(getDesmosApiKey());
    setModel(settings.geminiModel);
    setFailoverEnabled(settings.failover?.enabled !== false);
    setAllowPaidFailover(Boolean(settings.failover?.allowPaid));
    setFallbackChain(Array.isArray(settings.failover?.chain) && settings.failover.chain.length > 0
      ? [...settings.failover.chain]
      : [...DEFAULT_FALLBACK_CHAIN]);
    setAddChainModel('');
    setMqttUrl(settings.mqtt.url);
    setMqttUser(settings.mqtt.username);
    setMqttPass(settings.mqtt.password);
    setMqttTopics(settings.mqtt.topics.join(', '));
    setMqttClientId(settings.mqtt.clientId);
    setAutoConnect(settings.mqtt.autoConnect);
    setLocalMqttUrl(settings.localLab?.mqttUrl || 'ws://100.64.0.1:9001/mqtt');
    setLocalLlmBaseUrl(settings.localLab?.llmBaseUrl || 'http://100.64.0.1:11434/v1');
    setLocalLlmModel(settings.localLab?.llmModel || 'qwen2.5-coder:7b');
    setTestResult(null);
    setTestingProvider(null);
    setLiveModels([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !cooldownState.active || cooldownState.active.length === 0) return undefined;
    const id = setInterval(() => setCooldownTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [open, cooldownState.active.length]);

  if (!open) return null;

  const urlCheck = mqttUrlValidator ? mqttUrlValidator(mqttUrl) : checkMqttUrlLocal(mqttUrl);
  const draftSettings = {
    geminiApiKey: geminiApiKey.trim(),
    openaiApiKey: openaiApiKey.trim(),
    openaiBaseUrl: openaiBaseUrl.trim() || DEFAULT_OPENAI_BASE_URL,
    openaiCustomModel: openaiCustomModel.trim(),
    anthropicApiKey: anthropicApiKey.trim(),
    geminiModel: model.trim() || DEFAULT_GEMINI_MODEL,
  };

  const now = Date.now();
  const activeCooldowns = (cooldownState.active || [])
    .filter((c) => c.until > now)
    .map((c) => ({ ...c, remainingMs: c.until - now }));
  const cooldownMap = new Map(activeCooldowns.map((c) => [c.model, c]));

  const handleSave = (e) => {
    e.preventDefault();
    const topics = mqttTopics.split(',').map((t) => t.trim()).filter(Boolean);
    setDesmosApiKey(desmosApiKey);
    updateSettings({
      geminiApiKey: geminiApiKey.trim(),
      openaiApiKey: openaiApiKey.trim(),
      openaiBaseUrl: openaiBaseUrl.trim().replace(/\/+$/, '') || DEFAULT_OPENAI_BASE_URL,
      openaiCustomModel: openaiCustomModel.trim(),
      anthropicApiKey: anthropicApiKey.trim(),
      geminiModel: model.trim() || DEFAULT_GEMINI_MODEL,
      failover: {
        enabled: failoverEnabled,
        allowPaid: allowPaidFailover,
        chain: fallbackChain.length > 0 ? fallbackChain : [...DEFAULT_FALLBACK_CHAIN],
      },
      mqtt: { url: mqttUrl.trim(), username: mqttUser, password: mqttPass, topics, clientId: mqttClientId.trim(), autoConnect },
      localLab: {
        ...(settings.localLab || {}),
        mqttUrl: localMqttUrl.trim() || 'ws://100.64.0.1:9001/mqtt',
        llmBaseUrl: localLlmBaseUrl.trim().replace(/\/+$/, '') || 'http://100.64.0.1:11434/v1',
        llmModel: localLlmModel.trim() || 'qwen2.5-coder:7b',
      },
    });
    vaultActions.toast('Settings saved to localStorage.', 'success');
    vaultActions.setModal(null);
  };

  const runTest = async (provider, fn) => {
    if (!fn) return;
    setTestingProvider(provider);
    setTestResult(null);
    try {
      const reply = await fn();
      setTestResult({ ok: true, text: `[${PROVIDER_META[provider]?.label || provider}] ${reply}` });
    } catch (err) {
      setTestResult({ ok: false, text: `[${PROVIDER_META[provider]?.label || provider}] ${err.message || 'Connection failed.'}` });
    } finally {
      setTestingProvider(null);
    }
  };

  const handleFetchModels = async () => {
    if (!onListModels || !geminiApiKey.trim()) return;
    setLoadingModels(true);
    setTestResult(null);
    try {
      const list = await onListModels(geminiApiKey.trim());
      setLiveModels(list);
      setTestResult({ ok: true, text: `Fetched ${list.length} available Gemini models.` });
    } catch (err) {
      setTestResult({ ok: false, text: err.message || 'Could not list models.' });
    } finally {
      setLoadingModels(false);
    }
  };

  const moveChainItem = (idx, dir) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= fallbackChain.length) return;
    setFallbackChain((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const removeChainItem = (modelId) => {
    setFallbackChain((prev) => prev.filter((id) => id !== modelId));
  };

  const handleAddChainModel = () => {
    const clean = addChainModel.trim();
    if (!clean || fallbackChain.includes(clean)) return;
    setFallbackChain((prev) => [...prev, clean]);
    setAddChainModel('');
  };

  const geminiChoices = liveModels.length > 0 ? liveModels : GEMINI_MODEL_PRESETS;
  const allKnownModels = Array.from(new Set([
    ...geminiChoices,
    ...OPENAI_MODEL_PRESETS,
    ...ANTHROPIC_MODEL_PRESETS,
    ...(openaiCustomModel.trim() ? [openaiCustomModel.trim()] : []),
  ])).filter((id) => !fallbackChain.includes(id));

  const getChainStatusBadge = (id) => {
    const provider = inferProviderForModel(id, draftSettings);
    const cd = cooldownMap.get(id);
    if (cd) {
      return { text: `cooldown ${formatCooldownRemaining(cd.remainingMs)}`, cls: 'bg-amber-950/60 border-amber-500/45 text-amber-200' };
    }
    if (!isProviderConfigured(provider, draftSettings)) {
      return { text: 'no key', cls: 'bg-slate-900 border-slate-700 text-slate-400' };
    }
    if (isPaidProvider(provider) && !allowPaidFailover) {
      return { text: 'paid-gated', cls: 'bg-violet-950/50 border-violet-500/35 text-violet-300' };
    }
    return { text: 'ready', cls: 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300' };
  };

  const openAiReady = isProviderConfigured('openai', draftSettings);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => vaultActions.setModal(null)}>
      <form onSubmit={handleSave} className="glass-strong hud-corners rounded-2xl w-full max-w-xl p-5 space-y-4 animate-in max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <span className="hud-label">System Configuration</span>
            <h2 className="text-lg font-extrabold text-white">Terminal Settings</h2>
          </div>
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <div className="flex flex-wrap gap-1 bg-void p-1 rounded-xl border border-slate-800">
          <button type="button" onClick={() => setTab('ai')} className={`flex-1 min-w-20 py-1.5 px-2 rounded-lg text-[11px] font-mono cursor-pointer ${tab === 'ai' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            ◈ Herta AI
          </button>
          <button type="button" onClick={() => setTab('calendar')} className={`flex-1 min-w-20 py-1.5 px-2 rounded-lg text-[11px] font-mono cursor-pointer ${tab === 'calendar' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            📅 Calendar
          </button>
          <button type="button" onClick={() => setTab('mqtt')} className={`flex-1 min-w-20 py-1.5 px-2 rounded-lg text-[11px] font-mono cursor-pointer ${tab === 'mqtt' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            📡 MQTT
          </button>
          <button type="button" onClick={() => setTab('local')} className={`flex-1 min-w-20 py-1.5 px-2 rounded-lg text-[11px] font-mono cursor-pointer ${tab === 'local' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            🧪 Local Lab
          </button>
          <button type="button" onClick={() => setTab('deck')} className={`flex-1 min-w-20 py-1.5 px-2 rounded-lg text-[11px] font-mono cursor-pointer ${tab === 'deck' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            🖥 Deck
          </button>
          <button type="button" onClick={() => setTab('health')} className={`flex-1 min-w-20 py-1.5 px-2 rounded-lg text-[11px] font-mono cursor-pointer ${tab === 'health' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            🩺 Health
          </button>
          <button type="button" onClick={() => setTab('backup')} className={`flex-1 min-w-20 py-1.5 px-2 rounded-lg text-[11px] font-mono cursor-pointer ${tab === 'backup' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            💾 Backup
          </button>
        </div>

        {tab === 'ai' ? (
          <div className="space-y-3">
            <div className="p-2.5 rounded-xl bg-violet-950/25 border border-violet-500/30 text-[11px] text-violet-200 leading-relaxed">
              All API keys and cooldowns are stored <strong>strictly in browser localStorage</strong> (<code className="text-cyan-300">{SETTINGS_STORAGE_KEY}</code>). Never uploaded to Firebase or committed to Git.
            </div>

            {/* Active Model */}
            <div className="p-3 rounded-xl bg-void/70 border border-slate-800 space-y-1.5">
              <label className="hud-label block">Active Model ID</label>
              <input value={model} onChange={(e) => setModel(e.target.value)} className="input-hud font-mono text-xs" placeholder={DEFAULT_GEMINI_MODEL} />
              <p className="text-[10px] font-mono text-slate-400">
                Detected provider: <span className="text-cyan-300">{PROVIDER_META[inferProviderForModel(model, draftSettings)]?.label || 'OpenAI / Compatible'}</span>
              </p>
            </div>

            {/* Google Gemini */}
            <div className="p-3 rounded-xl bg-void/70 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-cyan-200">Google Gemini</span>
                <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${geminiApiKey.trim() ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
                  {geminiApiKey.trim() ? 'configured' : 'no key'}
                </span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type={showGeminiKey ? 'text' : 'password'}
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="Enter your Gemini API key..."
                  className="input-hud font-mono flex-1 text-xs"
                  autoComplete="off"
                />
                <button type="button" onClick={() => setShowGeminiKey((v) => !v)} className="btn !text-[10px] cursor-pointer">{showGeminiKey ? 'Hide' : 'Show'}</button>
                <button type="button" onClick={() => { setGeminiApiKey(''); clearGeminiKey(); }} className="btn btn-danger !text-[10px] cursor-pointer">Clear</button>
              </div>
              <div>
                <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                  {geminiChoices.map((p) => (
                    <button key={p} type="button" onClick={() => setModel(p)} className={`px-2 py-0.5 rounded-lg text-[10px] font-mono border cursor-pointer ${model === p ? 'chip-active' : 'bg-abyss border-slate-800 text-slate-400'}`}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              {(onTestGemini || onListModels) && (
                <div className="flex flex-wrap gap-1.5">
                  {onTestGemini && (
                    <button
                      type="button"
                      disabled={Boolean(testingProvider) || !geminiApiKey.trim()}
                      onClick={() => runTest('gemini', () => onTestGemini(geminiApiKey.trim(), /^gemini-/i.test(model.trim()) ? model.trim() : DEFAULT_GEMINI_MODEL))}
                      className="btn !py-1 !text-[10px] cursor-pointer"
                    >
                      {testingProvider === 'gemini' ? 'Testing...' : 'Test Gemini'}
                    </button>
                  )}
                  {onListModels && (
                    <button type="button" disabled={loadingModels || !geminiApiKey.trim()} onClick={handleFetchModels} className="btn !py-1 !text-[10px] cursor-pointer">
                      {loadingModels ? 'Fetching...' : 'Fetch Live Models'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* OpenAI / OpenAI-Compatible */}
            <div className="p-3 rounded-xl bg-void/70 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-violet-200">OpenAI / OpenAI-Compatible</span>
                <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${openAiReady ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
                  {openAiReady ? (openaiApiKey.trim() ? 'configured' : 'local endpoint') : 'no key'}
                </span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type={showOpenAiKey ? 'text' : 'password'}
                  value={openaiApiKey}
                  onChange={(e) => setOpenaiApiKey(e.target.value)}
                  placeholder="sk-... (optional for local Ollama)"
                  className="input-hud font-mono flex-1 text-xs"
                  autoComplete="off"
                />
                <button type="button" onClick={() => setShowOpenAiKey((v) => !v)} className="btn !text-[10px] cursor-pointer">{showOpenAiKey ? 'Hide' : 'Show'}</button>
                <button type="button" onClick={() => { setOpenaiApiKey(''); clearOpenAiKey(); }} className="btn btn-danger !text-[10px] cursor-pointer">Clear</button>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="hud-label">Custom Base URL</label>
                  <div className="flex gap-1">
                    {OPENAI_URL_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setOpenaiBaseUrl(preset.url)}
                        className="px-1.5 py-0.5 rounded bg-abyss border border-slate-800 hover:border-cyan-400/50 text-[9px] font-mono text-slate-300 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  value={openaiBaseUrl}
                  onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                  placeholder={DEFAULT_OPENAI_BASE_URL}
                  className="input-hud font-mono text-xs"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-1.5 items-end">
                <div>
                  <label className="hud-label block mb-1">Custom Model ID (optional override)</label>
                  <input
                    value={openaiCustomModel}
                    onChange={(e) => setOpenaiCustomModel(e.target.value)}
                    placeholder="e.g. deepseek/deepseek-chat or qwen2.5-coder:7b"
                    className="input-hud font-mono text-xs"
                  />
                </div>
                {onTestOpenAi && (
                  <button
                    type="button"
                    disabled={Boolean(testingProvider) || !openAiReady}
                    onClick={() => runTest('openai', () => onTestOpenAi({
                      apiKey: openaiApiKey.trim(),
                      baseUrl: openaiBaseUrl.trim() || DEFAULT_OPENAI_BASE_URL,
                      model: openaiCustomModel.trim() || (inferProviderForModel(model, draftSettings) === 'openai' ? model.trim() : OPENAI_MODEL_PRESETS[0]),
                    }))}
                    className="btn !py-2 !text-[10px] cursor-pointer"
                  >
                    {testingProvider === 'openai' ? 'Testing...' : 'Test OpenAI'}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {OPENAI_MODEL_PRESETS.map((p) => (
                  <button key={p} type="button" onClick={() => setModel(p)} className={`px-2 py-0.5 rounded-lg text-[10px] font-mono border cursor-pointer ${model === p ? 'chip-active' : 'bg-abyss border-slate-800 text-slate-400'}`}>
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {/* Anthropic Claude */}
            <div className="p-3 rounded-xl bg-void/70 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-200">Anthropic (Claude)</span>
                <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${anthropicApiKey.trim() ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
                  {anthropicApiKey.trim() ? 'configured' : 'no key'}
                </span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type={showAnthropicKey ? 'text' : 'password'}
                  value={anthropicApiKey}
                  onChange={(e) => setAnthropicApiKey(e.target.value)}
                  placeholder="sk-ant-..."
                  className="input-hud font-mono flex-1 text-xs"
                  autoComplete="off"
                />
                <button type="button" onClick={() => setShowAnthropicKey((v) => !v)} className="btn !text-[10px] cursor-pointer">{showAnthropicKey ? 'Hide' : 'Show'}</button>
                <button type="button" onClick={() => { setAnthropicApiKey(''); clearAnthropicKey(); }} className="btn btn-danger !text-[10px] cursor-pointer">Clear</button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {ANTHROPIC_MODEL_PRESETS.map((p) => (
                    <button key={p} type="button" onClick={() => setModel(p)} className={`px-2 py-0.5 rounded-lg text-[10px] font-mono border cursor-pointer ${model === p ? 'chip-active' : 'bg-abyss border-slate-800 text-slate-400'}`}>
                      {p}
                    </button>
                  ))}
                </div>
                {onTestAnthropic && (
                  <button
                    type="button"
                    disabled={Boolean(testingProvider) || !anthropicApiKey.trim()}
                    onClick={() => runTest('anthropic', () => onTestAnthropic({
                      apiKey: anthropicApiKey.trim(),
                      model: /^claude-/i.test(model.trim()) ? model.trim() : ANTHROPIC_MODEL_PRESETS[0],
                    }))}
                    className="btn !py-1 !text-[10px] cursor-pointer"
                  >
                    {testingProvider === 'anthropic' ? 'Testing...' : 'Test Claude'}
                  </button>
                )}
              </div>
              <p className="text-[10px] text-slate-400">
                Uses <code className="text-cyan-300/80">anthropic-dangerous-direct-browser-access</code> for direct GitHub Pages CORS calls.
              </p>
            </div>

            {/* Desmos Graphing API (v1.12) Integration */}
            <div className="p-3 rounded-xl bg-void/70 border border-cyan-500/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-cyan-200">Desmos Graphing API (v1.12)</span>
                <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${desmosApiKey.trim() ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
                  {desmosApiKey.trim() ? 'configured' : 'no key'}
                </span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type={showDesmosKey ? 'text' : 'password'}
                  value={desmosApiKey}
                  onChange={(e) => setDesmosApiKeyState(e.target.value)}
                  placeholder="Enter your personal Desmos API key..."
                  className="input-hud font-mono flex-1 text-xs"
                  autoComplete="off"
                />
                <button type="button" onClick={() => setShowDesmosKey((v) => !v)} className="btn !text-[10px] cursor-pointer">{showDesmosKey ? 'Hide' : 'Show'}</button>
                <button type="button" onClick={() => { setDesmosApiKeyState(''); clearDesmosApiKey(); }} className="btn btn-danger !text-[10px] cursor-pointer">Clear</button>
              </div>
              <p className="text-[10px] text-slate-400 leading-relaxed">
                Stored strictly in <code className="text-cyan-300/80">{DESMOS_API_KEY_STORAGE_KEY}</code> (never sent to Firestore). Get a free Personal key at{' '}
                <a href={DESMOS_PORTAL_URL} target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:underline">
                  desmos.com/my-api
                </a>.
              </p>
            </div>

            {testResult && (
              <p className={`text-xs font-mono p-2 rounded-lg border break-words ${testResult.ok ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200' : 'bg-rose-950/40 border-rose-500/40 text-rose-200'}`}>
                {testResult.text}
              </p>
            )}

            {/* Auto-Failover & Cooldowns */}
            <div className="p-3 rounded-xl bg-void/70 border border-violet-500/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">Auto-Failover & Cooldowns</span>
                <button
                  type="button"
                  onClick={() => setFallbackChain([...DEFAULT_FALLBACK_CHAIN])}
                  className="text-[10px] font-mono text-cyan-300 hover:underline cursor-pointer"
                >
                  Reset Default Chain
                </button>
              </div>
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={failoverEnabled} onChange={(e) => setFailoverEnabled(e.target.checked)} />
                  <span>Auto-switch model on quota/rate limit (429 / 503 / 402)</span>
                </label>
                <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={allowPaidFailover} onChange={(e) => setAllowPaidFailover(e.target.checked)} />
                  <span>Allow failover to paid providers (OpenAI / Claude)</span>
                </label>
              </div>

              <div className="space-y-1">
                <span className="hud-label block">Fallback Priority Order</span>
                {fallbackChain.map((id, idx) => {
                  const badge = getChainStatusBadge(id);
                  return (
                    <div key={id} className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-abyss/80 border border-slate-800 text-[10px] font-mono">
                      <span className="text-slate-500 w-4 shrink-0">#{idx + 1}</span>
                      <span className="text-slate-100 truncate flex-1">{id}</span>
                      <span className={`px-1.5 py-0.2 rounded border text-[9px] shrink-0 ${badge.cls}`}>{badge.text}</span>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveChainItem(idx, -1)}
                        title="Move up"
                        aria-label={`Move ${id} up`}
                        className="px-1 text-slate-400 hover:text-cyan-300 disabled:opacity-25 cursor-pointer"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={idx === fallbackChain.length - 1}
                        onClick={() => moveChainItem(idx, 1)}
                        title="Move down"
                        aria-label={`Move ${id} down`}
                        className="px-1 text-slate-400 hover:text-cyan-300 disabled:opacity-25 cursor-pointer"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        disabled={fallbackChain.length <= 1}
                        onClick={() => removeChainItem(id)}
                        title="Remove from chain"
                        aria-label={`Remove ${id}`}
                        className="px-1 text-slate-500 hover:text-rose-400 disabled:opacity-25 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
                {allKnownModels.length > 0 && (
                  <div className="flex gap-1.5 pt-1">
                    <select
                      value={addChainModel}
                      onChange={(e) => setAddChainModel(e.target.value)}
                      className="input-hud font-mono text-[10px] flex-1 !py-1"
                    >
                      <option value="">+ Select model to add...</option>
                      {allKnownModels.map((id) => (
                        <option key={id} value={id}>{id}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!addChainModel}
                      onClick={handleAddChainModel}
                      className="btn !py-1 !px-2.5 !text-[10px] cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="hud-label">Active Cooldowns ({activeCooldowns.length})</span>
                  <button
                    type="button"
                    disabled={activeCooldowns.length === 0}
                    onClick={() => {
                      resetAllCooldowns();
                      vaultActions.toast('All LLM cooldowns cleared.', 'info');
                    }}
                    className="btn !py-0.5 !px-2 !text-[10px] cursor-pointer disabled:opacity-40"
                  >
                    Reset Cooldowns
                  </button>
                </div>
                {activeCooldowns.length === 0 ? (
                  <p className="text-[10px] font-mono text-slate-500">No models currently in cooldown.</p>
                ) : (
                  <div className="space-y-1">
                    {activeCooldowns.map((cd) => (
                      <div key={cd.model} className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-amber-950/30 border border-amber-500/35 text-[10px] font-mono text-amber-100">
                        <span className="truncate">{cd.model} • {cd.reason || cd.status}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-amber-300">{formatCooldownRemaining(cd.remainingMs)}</span>
                          <button
                            type="button"
                            onClick={() => clearModelCooldown(cd.model)}
                            className="text-[9px] text-cyan-300 hover:underline cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : tab === 'calendar' ? (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-void/80 border border-cyan-500/35 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="hud-label !text-cyan-300">Google Calendar OAuth Bridge</div>
                <div className="text-xs font-mono text-slate-200 mt-0.5">
                  {gcalStatus.connected
                    ? `Connected (${gcalStatus.readOnly ? 'Read-Only' : 'Events R/W'}) • ${gcalStatus.minutesRemaining}m left`
                    : gcalStatus.expired
                      ? 'Token expired — click Reconnect'
                      : 'Disconnected'}
                </div>
              </div>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${
                gcalStatus.connected
                  ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
                  : gcalStatus.expired
                    ? 'bg-amber-950/60 border-amber-500/50 text-amber-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}>
                {gcalStatus.connected ? 'LIVE' : gcalStatus.expired ? 'EXPIRED' : 'OFFLINE'}
              </span>
            </div>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-void/70 border border-slate-800 text-xs font-mono text-slate-200 cursor-pointer">
              <div>
                <div className="font-bold">Read-Only Mode</div>
                <div className="text-[10px] text-slate-400">Uses <code>calendar.readonly</code> scope and blocks event creation proposals.</div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(settings.calendar?.readOnly)}
                onChange={(e) => updateSettings({ calendar: { readOnly: e.target.checked } })}
              />
            </label>

            {calError && (
              <p className="text-[11px] font-mono p-2 rounded-lg bg-rose-950/50 border border-rose-500/45 text-rose-200">{calError}</p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={calBusy}
                onClick={async () => {
                  setCalBusy(true);
                  setCalError('');
                  try {
                    await connectGoogleCalendar({ readOnly: Boolean(settings.calendar?.readOnly) });
                    vaultActions.toast('Google Calendar connected (sessionStorage only).', 'success');
                  } catch (err) {
                    setCalError(err?.message || 'Google Calendar OAuth failed.');
                  } finally {
                    setCalBusy(false);
                  }
                }}
                className="btn btn-primary cursor-pointer"
              >
                {calBusy ? 'Connecting…' : gcalStatus.connected || gcalStatus.expired ? 'Reconnect Calendar' : 'Connect Google Calendar'}
              </button>
              {(gcalStatus.connected || gcalStatus.expired) && (
                <button
                  type="button"
                  onClick={() => {
                    disconnectGoogleCalendar();
                    vaultActions.toast('Google Calendar disconnected & token cleared.', 'info');
                  }}
                  className="btn btn-danger cursor-pointer"
                >
                  Disconnect
                </button>
              )}
            </div>

            <div className="p-3 rounded-xl bg-violet-950/25 border border-violet-500/30 text-[11px] text-violet-100 space-y-1">
              <div className="hud-label !text-[9px]">Google Cloud Console Checklist</div>
              <p>1. Enable <strong>Google Calendar API</strong> in your GCP project.</p>
              <p>2. Add your email under <strong>OAuth Consent Screen → Test Users</strong> (with calendar scopes).</p>
              <p>3. Add this app origin to <strong>Authorized JavaScript origins</strong> (GitHub Pages / localhost).</p>
            </div>
            <p className="text-[10px] font-mono text-slate-400">
              Tokens stay strictly in <code>sessionStorage</code> (~55m TTL) and are never written to Firestore.
            </p>
          </div>
        ) : tab === 'mqtt' ? (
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
                <p className="mt-1.5 text-[11px] font-mono text-rose-200 bg-rose-950/50 border border-rose-500/50 rounded-lg p-2">
                  ⚠ {urlCheck.warning}
                </p>
              )}
              {urlCheck.level === 'warn' && (
                <p className="mt-1.5 text-[11px] font-mono text-amber-200 bg-amber-950/50 border border-amber-500/50 rounded-lg p-2">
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
        ) : tab === 'local' ? (
          <div className="space-y-3">
            <div className="p-2.5 rounded-xl bg-emerald-950/25 border border-emerald-500/35 text-[11px] text-emerald-100 leading-relaxed">
              <strong>1-Click Local Lab Mode</strong> atomically switches both MQTT and Herta&apos;s LLM endpoint to your local Ubuntu / Tailscale / LAN stack, and restores cloud endpoints cleanly when toggled off.
            </div>
            <div>
              <label className="hud-label block mb-1">Local MQTT WebSocket URL</label>
              <input
                value={localMqttUrl}
                onChange={(e) => setLocalMqttUrl(e.target.value)}
                placeholder="ws://<tailscale-ip>:9001/mqtt"
                className="input-hud font-mono text-xs"
              />
              <p className="mt-1 text-[10px] font-mono text-slate-400">
                Supports Tailscale (<code>100.64.x.x</code> / <code>*.ts.net</code>), LAN (<code>192.168.x.x</code>), or <code>localhost</code>. Use <code>wss://</code> if serving over HTTPS.
              </p>
            </div>
            <div>
              <label className="hud-label block mb-1">Local Ollama / OpenAI-Compatible Base URL</label>
              <input
                value={localLlmBaseUrl}
                onChange={(e) => setLocalLlmBaseUrl(e.target.value)}
                placeholder="http://<tailscale-ip>:11434/v1"
                className="input-hud font-mono text-xs"
              />
            </div>
            <div>
              <label className="hud-label block mb-1">Local Model ID</label>
              <input
                value={localLlmModel}
                onChange={(e) => setLocalLlmModel(e.target.value)}
                placeholder="qwen2.5-coder:7b"
                className="input-hud font-mono text-xs"
              />
            </div>
            <p className="text-[10px] font-mono text-slate-400">
              Current Local Lab status:{' '}
              <span className={settings.localLab?.enabled ? 'text-emerald-300 font-bold' : 'text-slate-300'}>
                {settings.localLab?.enabled ? 'ACTIVE' : 'STANDBY'}
              </span>
              . Toggle directly from the TopBar or Command Palette (<code>Ctrl+K</code>).
            </p>
          </div>
        ) : null}

        {tab === 'deck' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-void border border-cyan-500/35 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-white">Interactive Curio Deck (?deck=1)</div>
                  <div className="text-[10px] font-mono text-slate-400">4:3 / 16:9 distraction-free kiosk layout + Wake Lock + Night Dim</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    vaultActions.setModal(null);
                    vaultActions.openDeck();
                  }}
                  className="btn btn-primary !text-xs cursor-pointer"
                >
                  Launch Deck View
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs font-mono text-slate-200 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.deck?.mqttLedBridge !== false}
                  onChange={(e) => updateSettings({ deck: { ...(settings.deck || {}), mqttLedBridge: e.target.checked } })}
                  className="accent-cyan-400"
                />
                Publish throttled read-only JSON to <code>curio/deck/state</code> when MQTT is connected
              </label>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-violet-300 font-bold">ESP32-S3 + WS2812B LED Mapping Reference</span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(ESP32_S3_LED_REFERENCE);
                      vaultActions.toast('Copied ESP32-S3 LED reference.', 'success');
                    } catch {
                      vaultActions.toast('Clipboard unavailable.', 'warn');
                    }
                  }}
                  className="btn !py-0.5 !px-2 !text-[10px] cursor-pointer"
                >
                  Copy
                </button>
              </div>
              <pre className="p-2.5 rounded-xl bg-void border border-slate-800 text-[10px] font-mono text-cyan-100 overflow-x-auto">{ESP32_S3_LED_REFERENCE}</pre>
            </div>
          </div>
        )}

        {tab === 'health' && <SystemHealthTab />}
        {tab === 'backup' && <FullBackupTab />}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn cursor-pointer">Cancel</button>
          <button type="submit" className="btn btn-primary cursor-pointer">Save Settings</button>
        </div>
      </form>
    </div>
  );
}
