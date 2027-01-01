/**
 * Fast client-side context token estimator for Herta threads.
 * Rough heuristic: ~chars / 4 for text + fixed weight per image attachment.
 */
export const IMAGE_TOKEN_WEIGHT = 1024;
export const AMBER_TOKEN_THRESHOLD = 25000;
export const RED_TOKEN_THRESHOLD = 60000;

export function formatTokenLabel(tokens) {
  const n = Math.max(0, Math.round(Number(tokens) || 0));
  if (n < 1000) return `~${n} tok`;
  const k = n / 1000;
  return `~${k >= 100 ? Math.round(k) : k.toFixed(1)}k tok`;
}

export function estimateThreadTokens({
  systemInstruction = '',
  messages = [],
  stagedImagesCount = 0,
} = {}) {
  const sysChars = String(systemInstruction || '').length;
  let histChars = 0;
  let histImages = 0;

  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || m.synthetic) continue;
    histChars += String(m.text || '').length;
    if (Array.isArray(m.toolCalls)) {
      for (const tc of m.toolCalls) {
        histChars += String(tc?.name || '').length;
        try {
          if (tc?.args) histChars += JSON.stringify(tc.args).length;
          if (tc?.response) histChars += JSON.stringify(tc.response).length;
        } catch {
          /* ignore unserializable */
        }
      }
    }
    const imgCount = Math.max(
      Number(m.imageCount) || 0,
      Array.isArray(m.imageUrls) ? m.imageUrls.length : (m.imageUrl ? 1 : 0),
    );
    if (imgCount > 0) histImages += imgCount;
  }

  const systemTokens = Math.ceil(sysChars / 4);
  const historyTokens = Math.ceil(histChars / 4);
  const imageTokens = (histImages + Math.max(0, Number(stagedImagesCount) || 0)) * IMAGE_TOKEN_WEIGHT;
  const totalTokens = systemTokens + historyTokens + imageTokens;

  let level = 'normal';
  if (totalTokens > RED_TOKEN_THRESHOLD) level = 'red';
  else if (totalTokens > AMBER_TOKEN_THRESHOLD) level = 'amber';

  return {
    totalTokens,
    systemTokens,
    historyTokens,
    imageTokens,
    level,
    label: formatTokenLabel(totalTokens),
  };
}

/**
 * Detailed segmented token breakdown for Herta DevTools inspector.
 * Auto-extracts `<USER_MEMORY>...</USER_MEMORY>` from `systemInstruction` when
 * `memoryBlock` is not provided separately.
 */
export function estimateDetailedTokenBreakdown({
  systemInstruction = '',
  systemPromptBase = '',
  memoryBlock = '',
  messages = [],
  stagedImagesCount = 0,
} = {}) {
  let memText = String(memoryBlock || '');
  let baseText = String(systemPromptBase || '');

  if (!baseText && systemInstruction) {
    const rawSys = String(systemInstruction);
    const match = rawSys.match(/<USER_MEMORY>[\s\S]*?<\/USER_MEMORY>/i);
    if (match) {
      if (!memText) memText = match[0];
      baseText = rawSys.replace(match[0], '');
    } else {
      baseText = rawSys;
    }
  }

  let chatChars = 0;
  let toolChars = 0;
  let histImages = 0;

  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || m.synthetic) continue;
    chatChars += String(m.text || '').length;
    if (Array.isArray(m.toolCalls)) {
      for (const tc of m.toolCalls) {
        toolChars += String(tc?.name || '').length;
        try {
          if (tc?.args) toolChars += JSON.stringify(tc.args).length;
          if (tc?.response) toolChars += JSON.stringify(tc.response).length;
        } catch {
          /* ignore unserializable */
        }
      }
    }
    const imgCount = Math.max(
      Number(m.imageCount) || 0,
      Array.isArray(m.imageUrls) ? m.imageUrls.length : (m.imageUrl ? 1 : 0),
    );
    if (imgCount > 0) histImages += imgCount;
  }

  const systemPromptTokens = Math.ceil(baseText.length / 4);
  const memoryTokens = Math.ceil(memText.length / 4);
  const chatHistoryTokens = Math.ceil(chatChars / 4);
  const toolResultTokens = Math.ceil(toolChars / 4);
  const imageTokens = (histImages + Math.max(0, Number(stagedImagesCount) || 0)) * IMAGE_TOKEN_WEIGHT;
  const totalTokens = systemPromptTokens + memoryTokens + chatHistoryTokens + toolResultTokens + imageTokens;

  let level = 'normal';
  if (totalTokens > RED_TOKEN_THRESHOLD) level = 'red';
  else if (totalTokens > AMBER_TOKEN_THRESHOLD) level = 'amber';

  return {
    systemPromptTokens,
    memoryTokens,
    chatHistoryTokens,
    toolResultTokens,
    imageTokens,
    totalTokens,
    level,
    label: formatTokenLabel(totalTokens),
  };
}
