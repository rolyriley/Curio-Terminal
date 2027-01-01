/**
 * Local Lab Mode helpers — atomic switch between cloud endpoints and
 * local Ubuntu/Tailscale/LAN MQTT + Ollama/OpenAI-compatible stack.
 * Pure module (zero DOM/store imports so it runs directly in Node tests).
 */

export const DEFAULT_LOCAL_LAB = {
  enabled: false,
  mqttUrl: 'ws://100.64.0.1:9001/mqtt',
  llmBaseUrl: 'http://100.64.0.1:11434/v1',
  llmModel: 'qwen2.5-coder:7b',
  cloudSnapshot: null,
};

const LOCAL_OR_LAN_HOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:ts\.net|local))(:\d+)?(\/|$)/i;

export function isLocalOrLanEndpoint(baseUrl) {
  return LOCAL_OR_LAN_HOST_RE.test(String(baseUrl || '').trim());
}

export function normalizeLocalLab(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const snap = src.cloudSnapshot && typeof src.cloudSnapshot === 'object'
    ? {
      mqttUrl: typeof src.cloudSnapshot.mqttUrl === 'string' ? src.cloudSnapshot.mqttUrl : '',
      openaiBaseUrl: typeof src.cloudSnapshot.openaiBaseUrl === 'string' ? src.cloudSnapshot.openaiBaseUrl : '',
      openaiCustomModel: typeof src.cloudSnapshot.openaiCustomModel === 'string' ? src.cloudSnapshot.openaiCustomModel : '',
      geminiModel: typeof src.cloudSnapshot.geminiModel === 'string' ? src.cloudSnapshot.geminiModel : '',
    }
    : null;
  return {
    enabled: Boolean(src.enabled),
    mqttUrl: (typeof src.mqttUrl === 'string' && src.mqttUrl.trim())
      ? src.mqttUrl.trim()
      : DEFAULT_LOCAL_LAB.mqttUrl,
    llmBaseUrl: (typeof src.llmBaseUrl === 'string' && src.llmBaseUrl.trim())
      ? src.llmBaseUrl.trim().replace(/\/+$/, '')
      : DEFAULT_LOCAL_LAB.llmBaseUrl,
    llmModel: (typeof src.llmModel === 'string' && src.llmModel.trim())
      ? src.llmModel.trim()
      : DEFAULT_LOCAL_LAB.llmModel,
    cloudSnapshot: snap,
  };
}

/**
 * Pure atomic toggle: snapshots cloud MQTT + LLM endpoints when enabling
 * Local Lab Mode, and restores them cleanly when disabling.
 */
export function toggleLocalLabSettings(settings = {}, enable = true) {
  const curLab = normalizeLocalLab(settings.localLab);
  const curMqtt = settings.mqtt && typeof settings.mqtt === 'object' ? settings.mqtt : {};

  if (enable) {
    const cloudSnapshot = curLab.enabled && curLab.cloudSnapshot
      ? curLab.cloudSnapshot
      : {
        mqttUrl: String(curMqtt.url || ''),
        openaiBaseUrl: String(settings.openaiBaseUrl || 'https://api.openai.com/v1'),
        openaiCustomModel: String(settings.openaiCustomModel || ''),
        geminiModel: String(settings.geminiModel || 'gemini-helium'),
      };
    return {
      openaiBaseUrl: curLab.llmBaseUrl,
      openaiCustomModel: curLab.llmModel,
      geminiModel: curLab.llmModel,
      mqtt: {
        ...curMqtt,
        url: curLab.mqttUrl,
      },
      localLab: {
        ...curLab,
        enabled: true,
        cloudSnapshot,
      },
    };
  }

  const snap = curLab.cloudSnapshot || {};
  return {
    openaiBaseUrl: snap.openaiBaseUrl || 'https://api.openai.com/v1',
    openaiCustomModel: typeof snap.openaiCustomModel === 'string' ? snap.openaiCustomModel : '',
    geminiModel: snap.geminiModel || 'gemini-helium',
    mqtt: {
      ...curMqtt,
      url: typeof snap.mqttUrl === 'string' ? snap.mqttUrl : '',
    },
    localLab: {
      ...curLab,
      enabled: false,
      cloudSnapshot: null,
    },
  };
}
