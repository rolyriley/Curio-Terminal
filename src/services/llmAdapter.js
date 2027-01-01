/**
 * Unified Multi-Provider LLM Adapter & Auto-Failover Engine
 * Supports Google Gemini (native Interactions API), OpenAI / OpenAI-Compatible
 * (Chat Completions), and Anthropic Claude (Messages API with direct browser CORS).
 *
 * SECURITY INVARIANT: API keys and cooldowns stay strictly in localStorage;
 * this module never touches Firestore.
 */
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  PROVIDER_META,
  getProviderApiKey,
  inferProviderForModel,
  isPaidProvider,
  isProviderConfigured,
} from './settings.js';
import { cooldownManager, formatCooldownRemaining } from './llmCooldowns.js';
import { HERTA_INTERACTION_TOOLS, executeHertaTool } from './herta/tools.js';
import { runGeminiRound } from './herta/client.js';
import { stripBase64ImagesForStorage } from '../lib/imageAttach.js';

export const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_API_VERSION = '2023-06-01';
export const MAX_TOOL_ROUNDS = 4;

const FAILOVER_STATUSES = new Set([429, 503, 402]);
const DAILY_QUOTA_RE = /(rpd|per\s*day|daily|generate\s*requests?\s*per\s*day|generaterequestsperday|quota\s*exceeded|billing|hard\s*limit)/i;

function normalizeTurnParts(newTurnInput) {
  if (typeof newTurnInput === 'string') {
    const t = newTurnInput.trim();
    return t ? [{ type: 'text', text: t }] : [];
  }
  if (!Array.isArray(newTurnInput)) return [];
  const out = [];
  for (const item of newTurnInput) {
    if (!item || typeof item !== 'object') continue;
    if (item.type === 'text' && item.text) {
      out.push({ type: 'text', text: String(item.text) });
    } else if (item.type === 'image' && item.data) {
      out.push({
        type: 'image',
        mimeType: item.mimeType || item.mime_type || 'image/png',
        data: item.data,
      });
    }
  }
  return out;
}

/**
 * Builds canonical internal message list from persisted prior messages and
 * the current multimodal turn input. Persisted completed tool calls are
 * flattened into concise text notes so replay never emits dangling
 * `functionCall` parts without matching `functionResponse` turns.
 */
export function buildCanonicalHistory(priorMessages = [], newTurnInput = [], { maxTurns = 24 } = {}) {
  const usable = (Array.isArray(priorMessages) ? priorMessages : [])
    .filter((m) => m && !m.synthetic && !m.error)
    .filter((m) => {
      const txt = stripBase64ImagesForStorage(String(m.text || '')).trim();
      const hasTools = Array.isArray(m.toolCalls) && m.toolCalls.length > 0;
      return Boolean(txt || m.hadImage || hasTools);
    })
    .slice(-Math.max(2, maxTurns));

  const messages = [];
  for (const m of usable) {
    const cleanText = stripBase64ImagesForStorage(String(m.text || '')).trim();
    const baseText = m.hadImage && !cleanText.includes('[Image attached]')
      ? (cleanText ? `[Image previously attached]\n${cleanText}` : '[Image previously attached]')
      : cleanText;
    if (m.role === 'user') {
      if (!baseText) continue;
      messages.push({ role: 'user', parts: [{ type: 'text', text: baseText }] });
    } else {
      const tcNotes = (Array.isArray(m.toolCalls) ? m.toolCalls : [])
        .map((tc) => `[Executed ${tc.name}: ${tc.status === 'error' ? 'ERROR' : 'OK'}]`)
        .join('\n');
      const fullText = [tcNotes, baseText].filter(Boolean).join('\n');
      if (!fullText) continue;
      messages.push({ role: 'assistant', text: fullText, toolCalls: [] });
    }
  }

  const parts = normalizeTurnParts(newTurnInput);
  if (parts.length > 0) {
    messages.push({ role: 'user', parts });
  }
  return messages;
}

// ---------------------------------------------------------------------------
// Gemini translation (generateContent + thoughtSignature preservation)
// ---------------------------------------------------------------------------

export function toGeminiTools(tools = HERTA_INTERACTION_TOOLS) {
  return (Array.isArray(tools) ? tools : []).map((t) => ({
    type: 'function',
    name: t.name,
    description: t.description || '',
    parameters: t.parameters || { type: 'object', properties: {} },
  }));
}

export function toGeminiFunctionDeclarations(tools = HERTA_INTERACTION_TOOLS) {
  const list = Array.isArray(tools) ? tools : [];
  if (list.length === 0) return [];
  return [{
    functionDeclarations: list.map((t) => ({
      name: t.name,
      description: t.description || '',
      // Clone because @google/genai's tTool mutates parameters in place.
      parameters: structuredClone(t.parameters || { type: 'object', properties: {} }),
    })),
  }];
}

function formatFlattenedToolSummary(tc, toolMsg) {
  const name = tc?.name || toolMsg?.toolName || 'tool';
  const resultVal = toolMsg?.result ?? tc?.response;
  if (toolMsg?.isError || tc?.status === 'error' || (resultVal && typeof resultVal === 'object' && resultVal.ok === false)) {
    const errText = (resultVal && typeof resultVal === 'object' && resultVal.error) ? `: ${resultVal.error}` : '';
    return `[Executed ${name}: ERROR${errText}]`.slice(0, 400);
  }
  if (resultVal === undefined || resultVal === null) {
    return `[Executed ${name}: OK]`;
  }
  const raw = typeof resultVal === 'string' ? resultVal : JSON.stringify(resultVal);
  const clean = stripBase64ImagesForStorage(raw);
  const snippet = clean.length > 320 ? `${clean.slice(0, 317)}...` : clean;
  return `[Executed ${name}: OK — ${snippet}]`;
}

function getPartSignature(part) {
  if (!part || typeof part !== 'object') return null;
  if (typeof part.thoughtSignature === 'string' && part.thoughtSignature) return part.thoughtSignature;
  if (typeof part.thought_signature === 'string' && part.thought_signature) return part.thought_signature;
  return null;
}

/**
 * Encodes canonical messages into Gemini `generateContent` `contents`.
 * - Preserves raw `candidates[0].content.parts` (including `thought` and
 *   `thoughtSignature`) verbatim during active Gemini tool loops.
 * - Re-attaches `thoughtSignature` onto `functionCall` parts.
 * - Flattens unsigned legacy or cross-provider (OpenAI/Claude) tool calls
 *   into plain text summaries so Gemini thinking models never throw 400.
 */
export function toGeminiContents(messages = []) {
  const list = Array.isArray(messages) ? messages : [];
  const toolResultById = new Map();
  for (const m of list) {
    if (m?.role === 'tool' && m.toolCallId) {
      toolResultById.set(m.toolCallId, m);
    }
  }

  const contents = [];
  const unsignedToolIds = new Set();
  const geminiCallIdByToolId = new Map();
  const pushContent = (role, parts) => {
    if (!Array.isArray(parts) || parts.length === 0) return;
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push(...parts);
    } else {
      contents.push({ role, parts: [...parts] });
    }
  };

  for (const msg of list) {
    if (!msg) continue;

    if (msg.role === 'user') {
      const parts = [];
      for (const p of Array.isArray(msg.parts) ? msg.parts : []) {
        if (p?.type === 'text' && p.text) {
          parts.push({ text: p.text });
        } else if (p?.type === 'image' && p.data) {
          parts.push({
            inlineData: {
              mimeType: p.mimeType || 'image/png',
              data: p.data,
            },
          });
        }
      }
      pushContent('user', parts);
    } else if (msg.role === 'assistant') {
      const toolCalls = Array.isArray(msg.toolCalls) ? msg.toolCalls : [];
      const rawParts = Array.isArray(msg.rawGeminiParts) ? msg.rawGeminiParts : [];

      if (rawParts.length > 0) {
        const hasFuncCall = rawParts.some((p) => Boolean(p?.functionCall));
        const hasAnySig = rawParts.some((p) => Boolean(getPartSignature(p)));
        if (!hasFuncCall || hasAnySig) {
          const rawFcParts = rawParts.filter((p) => Boolean(p?.functionCall));
          toolCalls.forEach((tc, idx) => {
            if (!tc?.id) return;
            const rawFcId = rawFcParts[idx]?.functionCall?.id;
            const realId = typeof rawFcId === 'string' && rawFcId.trim()
              ? rawFcId.trim()
              : (tc.providerCallId || null);
            geminiCallIdByToolId.set(tc.id, realId);
          });
          const cloned = rawParts.map((p) => {
            const sig = getPartSignature(p);
            const out = p.functionCall
              ? { functionCall: { ...p.functionCall } }
              : { ...p };
            if (sig) {
              out.thoughtSignature = sig;
              delete out.thought_signature;
            }
            return out;
          });
          pushContent('model', cloned);
          continue;
        }
      }

      if (toolCalls.length === 0) {
        if (msg.text) pushContent('model', [{ text: msg.text }]);
        continue;
      }

      const firstSig = toolCalls[0]?.thoughtSignature || toolCalls[0]?.thought_signature || '';
      const hasSignedCall = Boolean(firstSig);

      if (hasSignedCall) {
        const parts = [];
        if (msg.text) parts.push({ text: msg.text });
        for (const tc of toolCalls) {
          const sig = tc.thoughtSignature || tc.thought_signature || '';
          const realId = tc.providerCallId !== undefined
            ? (tc.providerCallId || null)
            : (tc.id || null);
          if (tc.id) geminiCallIdByToolId.set(tc.id, realId);
          parts.push({
            functionCall: {
              name: tc.name,
              args: tc.args && typeof tc.args === 'object' ? tc.args : {},
              ...(realId ? { id: realId } : {}),
            },
            ...(sig ? { thoughtSignature: sig } : {}),
          });
        }
        pushContent('model', parts);
      } else {
        // Unsigned legacy or cross-provider tool call -> flatten cleanly!
        if (msg.text) pushContent('model', [{ text: msg.text }]);
        const summaryLines = [];
        for (const tc of toolCalls) {
          if (tc?.id) unsignedToolIds.add(tc.id);
          summaryLines.push(formatFlattenedToolSummary(tc, tc?.id ? toolResultById.get(tc.id) : null));
        }
        if (summaryLines.length > 0) {
          pushContent('user', [{ text: summaryLines.join('\n') }]);
        }
      }
    } else if (msg.role === 'tool') {
      if (unsignedToolIds.has(msg.toolCallId)) {
        // Already summarized above; preserve any tool-returned image attachment.
        if (msg.attachment?.data) {
          pushContent('user', [{
            inlineData: {
              mimeType: msg.attachment.mimeType || 'image/png',
              data: msg.attachment.data,
            },
          }]);
        }
        continue;
      }

      const realId = geminiCallIdByToolId.has(msg.toolCallId)
        ? geminiCallIdByToolId.get(msg.toolCallId)
        : null;
      const responseObj = msg.result && typeof msg.result === 'object' && !Array.isArray(msg.result)
        ? msg.result
        : { output: msg.result ?? null };
      pushContent('user', [{
        functionResponse: {
          ...(realId ? { id: realId } : {}),
          name: msg.toolName,
          response: responseObj,
          ...(msg.attachment?.data ? {
            parts: [{
              inlineData: {
                mimeType: msg.attachment.mimeType || 'image/png',
                data: msg.attachment.data,
              },
            }],
          } : {}),
        },
      }]);
    }
  }

  return contents;
}

export function toGeminiSteps(messages = []) {
  const steps = [];
  for (const msg of Array.isArray(messages) ? messages : []) {
    if (!msg) continue;
    if (msg.role === 'user') {
      const content = [];
      for (const p of Array.isArray(msg.parts) ? msg.parts : []) {
        if (p?.type === 'text' && p.text) {
          content.push({ type: 'text', text: p.text });
        } else if (p?.type === 'image' && p.data) {
          content.push({ type: 'image', mime_type: p.mimeType || 'image/png', data: p.data });
        }
      }
      if (content.length > 0) steps.push({ type: 'user_input', content });
    } else if (msg.role === 'assistant') {
      if (msg.text) {
        steps.push({ type: 'model_output', content: [{ type: 'text', text: msg.text }] });
      }
      for (const tc of Array.isArray(msg.toolCalls) ? msg.toolCalls : []) {
        steps.push({
          type: 'function_call',
          id: tc.id,
          name: tc.name,
          arguments: tc.args && typeof tc.args === 'object' ? tc.args : {},
          ...(tc.thoughtSignature ? { thoughtSignature: tc.thoughtSignature } : {}),
        });
      }
    } else if (msg.role === 'tool') {
      const resultText = typeof msg.result === 'string' ? msg.result : JSON.stringify(msg.result ?? {});
      steps.push({
        type: 'function_result',
        call_id: msg.toolCallId,
        name: msg.toolName,
        is_error: Boolean(msg.isError),
        result: msg.attachment?.data
          ? [
            { type: 'text', text: resultText },
            {
              type: 'image',
              data: msg.attachment.data,
              mime_type: msg.attachment.mimeType || 'image/png',
            },
          ]
          : resultText,
      });
    }
  }
  return steps;
}

export function buildGeminiRequest({
  model = DEFAULT_GEMINI_MODEL,
  systemInstruction = '',
  messages = [],
  tools = HERTA_INTERACTION_TOOLS,
}) {
  const fnTools = toGeminiFunctionDeclarations(tools);
  const config = {
    ...(systemInstruction ? { systemInstruction } : {}),
    ...(fnTools.length > 0 ? { tools: fnTools } : {}),
  };
  return {
    model: model || DEFAULT_GEMINI_MODEL,
    contents: toGeminiContents(messages),
    config,
  };
}

// ---------------------------------------------------------------------------
// OpenAI / OpenAI-Compatible translation
// ---------------------------------------------------------------------------

export function buildOpenAiEndpoint(baseUrl = DEFAULT_OPENAI_BASE_URL) {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '') || DEFAULT_OPENAI_BASE_URL;
  return /\/chat\/completions$/i.test(clean) ? clean : `${clean}/chat/completions`;
}

export function buildOpenAiHeaders(apiKey = '') {
  const headers = { 'Content-Type': 'application/json' };
  const key = String(apiKey || '').trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  return headers;
}

export function toOpenAiTools(tools = HERTA_INTERACTION_TOOLS) {
  return (Array.isArray(tools) ? tools : []).map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description || '',
      parameters: t.parameters || { type: 'object', properties: {} },
    },
  }));
}

export function buildOpenAiPayload({
  model,
  systemInstruction = '',
  messages = [],
  tools = HERTA_INTERACTION_TOOLS,
  stream = true,
}) {
  const out = [];
  if (systemInstruction) {
    out.push({ role: 'system', content: systemInstruction });
  }

  let pendingToolImages = [];
  const flushToolImages = () => {
    if (pendingToolImages.length === 0) return;
    out.push({
      role: 'user',
      content: [
        { type: 'text', text: 'Attached visual output from the tool call(s) above:' },
        ...pendingToolImages.map((img) => ({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType || 'image/png'};base64,${img.data}` },
        })),
      ],
    });
    pendingToolImages = [];
  };

  for (const msg of Array.isArray(messages) ? messages : []) {
    if (!msg) continue;
    if (msg.role !== 'tool') flushToolImages();

    if (msg.role === 'user') {
      const parts = Array.isArray(msg.parts) ? msg.parts : [];
      const hasImages = parts.some((p) => p?.type === 'image' && p.data);
      if (!hasImages) {
        const text = parts.filter((p) => p?.type === 'text' && p.text).map((p) => p.text).join('\n');
        if (text) out.push({ role: 'user', content: text });
      } else {
        const content = [];
        for (const p of parts) {
          if (p?.type === 'text' && p.text) {
            content.push({ type: 'text', text: p.text });
          } else if (p?.type === 'image' && p.data) {
            content.push({
              type: 'image_url',
              image_url: { url: `data:${p.mimeType || 'image/png'};base64,${p.data}` },
            });
          }
        }
        if (content.length > 0) out.push({ role: 'user', content });
      }
    } else if (msg.role === 'assistant') {
      const toolCalls = Array.isArray(msg.toolCalls) ? msg.toolCalls : [];
      const entry = { role: 'assistant', content: msg.text || (toolCalls.length > 0 ? null : '') };
      if (toolCalls.length > 0) {
        entry.tool_calls = toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.args && typeof tc.args === 'object' ? tc.args : {}),
          },
        }));
      }
      out.push(entry);
    } else if (msg.role === 'tool') {
      const resultText = typeof msg.result === 'string' ? msg.result : JSON.stringify(msg.result ?? {});
      out.push({
        role: 'tool',
        tool_call_id: msg.toolCallId,
        content: resultText,
      });
      if (msg.attachment?.data) {
        pendingToolImages.push(msg.attachment);
      }
    }
  }
  flushToolImages();

  const payload = {
    model,
    messages: out,
    stream,
  };
  if (Array.isArray(tools) && tools.length > 0) {
    payload.tools = toOpenAiTools(tools);
  }
  return payload;
}

// ---------------------------------------------------------------------------
// Anthropic Claude translation (direct browser CORS, NO temp/top_p/top_k)
// ---------------------------------------------------------------------------

export function buildAnthropicHeaders(apiKey = '') {
  return {
    'Content-Type': 'application/json',
    'x-api-key': String(apiKey || '').trim(),
    'anthropic-version': ANTHROPIC_API_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

export function toAnthropicTools(tools = HERTA_INTERACTION_TOOLS) {
  return (Array.isArray(tools) ? tools : []).map((t) => ({
    name: t.name,
    description: t.description || '',
    input_schema: t.parameters || { type: 'object', properties: {} },
  }));
}

export function buildAnthropicPayload({
  model,
  systemInstruction = '',
  messages = [],
  tools = HERTA_INTERACTION_TOOLS,
  stream = true,
  maxTokens = 4096,
}) {
  const out = [];
  const pushRoleBlocks = (role, blocks) => {
    if (!Array.isArray(blocks) || blocks.length === 0) return;
    const prev = out[out.length - 1];
    if (prev && prev.role === role) {
      prev.content.push(...blocks);
    } else {
      out.push({ role, content: [...blocks] });
    }
  };

  for (const msg of Array.isArray(messages) ? messages : []) {
    if (!msg) continue;
    if (msg.role === 'user') {
      const blocks = [];
      for (const p of Array.isArray(msg.parts) ? msg.parts : []) {
        if (p?.type === 'text' && p.text) {
          blocks.push({ type: 'text', text: p.text });
        } else if (p?.type === 'image' && p.data) {
          blocks.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: p.mimeType || 'image/png',
              data: p.data,
            },
          });
        }
      }
      pushRoleBlocks('user', blocks);
    } else if (msg.role === 'assistant') {
      const blocks = [];
      if (msg.text) blocks.push({ type: 'text', text: msg.text });
      for (const tc of Array.isArray(msg.toolCalls) ? msg.toolCalls : []) {
        blocks.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.name,
          input: tc.args && typeof tc.args === 'object' ? tc.args : {},
        });
      }
      pushRoleBlocks('assistant', blocks);
    } else if (msg.role === 'tool') {
      const resultText = typeof msg.result === 'string' ? msg.result : JSON.stringify(msg.result ?? {});
      const content = msg.attachment?.data
        ? [
          { type: 'text', text: resultText },
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: msg.attachment.mimeType || 'image/png',
              data: msg.attachment.data,
            },
          },
        ]
        : resultText;
      pushRoleBlocks('user', [{
        type: 'tool_result',
        tool_use_id: msg.toolCallId,
        ...(msg.isError ? { is_error: true } : {}),
        content,
      }]);
    }
  }

  const payload = {
    model,
    max_tokens: maxTokens,
    messages: out,
    stream,
  };
  if (systemInstruction) payload.system = systemInstruction;
  if (Array.isArray(tools) && tools.length > 0) {
    payload.tools = toAnthropicTools(tools);
  }
  return payload;
}

// ---------------------------------------------------------------------------
// SSE streaming & error helpers
// ---------------------------------------------------------------------------

function makeHttpError(status, message, rawText = '') {
  const err = new Error(message || `HTTP ${status}`);
  if (status) err.status = Number(status);
  if (rawText) err.rawMessage = rawText;
  return err;
}

async function parseErrorResponse(res, providerLabel) {
  let raw = '';
  try { raw = await res.text(); } catch { /* noop */ }
  let parsedMsg = '';
  try {
    const json = JSON.parse(raw);
    parsedMsg = json?.error?.message || json?.message || (typeof json?.error === 'string' ? json.error : '');
  } catch {
    parsedMsg = raw.trim().slice(0, 260);
  }
  const msg = parsedMsg
    ? `${providerLabel} (${res.status}): ${parsedMsg}`
    : `${providerLabel} request failed with HTTP ${res.status}.`;
  return makeHttpError(res.status, msg, raw || parsedMsg);
}

export async function readSseStream(body, onEvent, signal) {
  if (!body || typeof body.getReader !== 'function') return;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchFrame = (frame) => {
    const lines = frame.split('\n');
    let event = '';
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length > 0) {
      onEvent({ event, data: dataLines.join('\n') });
    }
  };

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let sep = buffer.indexOf('\n\n');
      while (sep >= 0) {
        const frame = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        if (frame.trim()) dispatchFrame(frame);
        sep = buffer.indexOf('\n\n');
      }
    }
    if (buffer.trim() && !signal?.aborted) {
      dispatchFrame(buffer);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* noop */ }
  }
}

function safeParseJsonObject(raw) {
  if (raw && typeof raw === 'object') return raw;
  const txt = String(raw || '').trim();
  if (!txt) return {};
  try {
    const parsed = JSON.parse(txt);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function runOpenAiRound({
  apiKey,
  baseUrl = DEFAULT_OPENAI_BASE_URL,
  model,
  systemInstruction,
  messages,
  tools = HERTA_INTERACTION_TOOLS,
  signal,
  onTextDelta,
  fetchImpl = globalThis.fetch,
}) {
  const endpoint = buildOpenAiEndpoint(baseUrl);
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: buildOpenAiHeaders(apiKey),
    body: JSON.stringify(buildOpenAiPayload({ model, systemInstruction, messages, tools, stream: true })),
    ...(signal ? { signal } : {}),
  });

  if (!res.ok) throw await parseErrorResponse(res, 'OpenAI-compatible API');

  const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
  if (contentType.includes('application/json') || !res.body) {
    const json = await res.json();
    const msg = json?.choices?.[0]?.message || {};
    const text = typeof msg.content === 'string' ? msg.content : '';
    if (text) onTextDelta?.(text);
    const toolCalls = (Array.isArray(msg.tool_calls) ? msg.tool_calls : []).map((tc, i) => ({
      id: tc.id || `call_${Date.now()}_${i}`,
      name: tc.function?.name || '',
      args: safeParseJsonObject(tc.function?.arguments),
    })).filter((tc) => tc.name);
    return { text, toolCalls, interactionId: null, aborted: Boolean(signal?.aborted) };
  }

  const textChunks = [];
  const toolBuf = new Map();

  await readSseStream(res.body, ({ data }) => {
    if (data === '[DONE]') return;
    let payload;
    try { payload = JSON.parse(data); } catch { return; }
    if (payload?.error) {
      const code = Number(payload.error.code ?? payload.error.status) || 0;
      throw makeHttpError(code, payload.error.message || 'OpenAI streaming error');
    }
    const delta = payload?.choices?.[0]?.delta;
    if (!delta) return;
    if (typeof delta.content === 'string' && delta.content) {
      textChunks.push(delta.content);
      onTextDelta?.(delta.content);
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const idx = Number.isInteger(tc.index) ? tc.index : 0;
        const cur = toolBuf.get(idx) || { id: '', name: '', argsBuf: '' };
        if (tc.id) cur.id = tc.id;
        if (tc.function?.name) cur.name += tc.function.name;
        if (tc.function?.arguments) cur.argsBuf += tc.function.arguments;
        toolBuf.set(idx, cur);
      }
    }
  }, signal);

  const toolCalls = Array.from(toolBuf.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([idx, cur]) => ({
      id: cur.id || `${cur.name}_${Date.now()}_${idx}`,
      name: cur.name,
      args: safeParseJsonObject(cur.argsBuf),
    }))
    .filter((tc) => tc.name);

  return {
    text: textChunks.join(''),
    toolCalls,
    interactionId: null,
    aborted: Boolean(signal?.aborted),
  };
}

export async function runAnthropicRound({
  apiKey,
  model,
  systemInstruction,
  messages,
  tools = HERTA_INTERACTION_TOOLS,
  signal,
  onTextDelta,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey) throw makeHttpError(401, 'No Anthropic API key configured. Open Settings → Herta AI (BYOK).');

  const res = await fetchImpl(ANTHROPIC_MESSAGES_URL, {
    method: 'POST',
    headers: buildAnthropicHeaders(apiKey),
    body: JSON.stringify(buildAnthropicPayload({ model, systemInstruction, messages, tools, stream: true })),
    ...(signal ? { signal } : {}),
  });

  if (!res.ok) throw await parseErrorResponse(res, 'Anthropic Claude API');

  const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
  if (contentType.includes('application/json') || !res.body) {
    const json = await res.json();
    const blocks = Array.isArray(json?.content) ? json.content : [];
    const textParts = [];
    const toolCalls = [];
    for (const b of blocks) {
      if (b?.type === 'text' && b.text) textParts.push(b.text);
      else if (b?.type === 'tool_use' && b.name) {
        toolCalls.push({
          id: b.id || `${b.name}_${Date.now()}`,
          name: b.name,
          args: b.input && typeof b.input === 'object' ? b.input : {},
        });
      }
    }
    const text = textParts.join('');
    if (text) onTextDelta?.(text);
    return { text, toolCalls, interactionId: null, aborted: Boolean(signal?.aborted) };
  }

  const textChunks = [];
  const blocksByIndex = new Map();

  await readSseStream(res.body, ({ event, data }) => {
    let payload;
    try { payload = JSON.parse(data); } catch { return; }
    const type = payload?.type || event;

    if (type === 'content_block_start') {
      const cb = payload.content_block || {};
      const entry = { type: cb.type, id: cb.id || '', name: cb.name || '', input: cb.input, argsBuf: '' };
      blocksByIndex.set(payload.index, entry);
      if (cb.type === 'text' && cb.text) {
        textChunks.push(cb.text);
        onTextDelta?.(cb.text);
      }
    } else if (type === 'content_block_delta') {
      const entry = blocksByIndex.get(payload.index);
      const delta = payload.delta || {};
      if (delta.type === 'text_delta' && delta.text) {
        textChunks.push(delta.text);
        onTextDelta?.(delta.text);
      } else if (delta.type === 'input_json_delta' && entry) {
        entry.argsBuf += delta.partial_json || '';
      }
    } else if (type === 'error') {
      const errObj = payload.error || {};
      const msg = errObj.message || 'Anthropic streaming error';
      let code = Number(errObj.status) || 0;
      if (!code && errObj.type === 'rate_limit_error') code = 429;
      if (!code && errObj.type === 'overloaded_error') code = 503;
      if (!code && errObj.type === 'invalid_request_error') code = 400;
      throw makeHttpError(code, `Anthropic Claude API: ${msg}`);
    }
  }, signal);

  const toolCalls = Array.from(blocksByIndex.entries())
    .sort((a, b) => a[0] - b[0])
    .filter(([, b]) => b.type === 'tool_use' && b.name)
    .map(([idx, b]) => ({
      id: b.id || `${b.name}_${Date.now()}_${idx}`,
      name: b.name,
      args: b.argsBuf.trim() ? safeParseJsonObject(b.argsBuf) : (b.input && typeof b.input === 'object' ? b.input : {}),
    }));

  return {
    text: textChunks.join(''),
    toolCalls,
    interactionId: null,
    aborted: Boolean(signal?.aborted),
  };
}

// ---------------------------------------------------------------------------
// Error classification & deterministic auto-failover engine
// ---------------------------------------------------------------------------

export function classifyLlmError(err) {
  if (err?.name === 'AbortError') {
    return { status: 0, failoverEligible: false, isDailyQuota: false, shortReason: 'aborted', message: 'Request aborted.' };
  }
  const message = String(err?.message || err || 'Unknown LLM error');
  const raw = String(err?.rawMessage || message);
  let status = Number(err?.status ?? err?.statusCode ?? err?.response?.status) || 0;
  if (!status) {
    const m = /\b(400|401|402|403|404|408|409|422|429|500|502|503|504)\b/.exec(raw);
    if (m) status = Number(m[1]);
  }
  if (!status && /insufficient\s*(credit|balance|quota)|payment\s*required/i.test(raw)) {
    status = 402;
  } else if (!status && /rate\s*limit|too\s*many\s*requests|resource_exhausted/i.test(raw)) {
    status = 429;
  } else if (!status && /overloaded|service\s*unavailable/i.test(raw)) {
    status = 503;
  }

  const failoverEligible = FAILOVER_STATUSES.has(status);
  const isDailyQuota = status === 429 && DAILY_QUOTA_RE.test(raw);
  const shortReason = status === 429
    ? (isDailyQuota ? '429 (daily quota)' : '429')
    : status === 503
      ? '503 (overloaded)'
      : status === 402
        ? '402 (credits)'
        : status
          ? `HTTP ${status}`
          : 'error';

  return { status, failoverEligible, isDailyQuota, shortReason, message };
}

export function resolveCandidateModels({ primaryModel, settings, cooldowns = cooldownManager, now = () => Date.now() }) {
  const t = now();
  const modelId = String(primaryModel || settings?.geminiModel || DEFAULT_GEMINI_MODEL).trim();
  const primaryProvider = inferProviderForModel(modelId, settings);
  if (!isProviderConfigured(primaryProvider, settings)) {
    const label = PROVIDER_META[primaryProvider]?.label || primaryProvider;
    throw new Error(`No API key configured for ${label} (${modelId}). Open Settings → Herta AI (BYOK) or pick a configured model.`);
  }

  const failoverEnabled = settings?.failover?.enabled !== false;
  const allowPaid = Boolean(settings?.failover?.allowPaid);
  const chain = Array.isArray(settings?.failover?.chain) ? settings.failover.chain : [];

  const candidates = [];
  const skipped = [];
  const seen = new Set();
  let proactiveSkip = null;

  seen.add(modelId);
  const primaryCd = failoverEnabled && cooldowns ? cooldowns.getCooldown(modelId, t) : null;
  if (primaryCd) {
    const reason = `${primaryCd.status || 429} cooldown (${formatCooldownRemaining(primaryCd.remainingMs)} left)`;
    proactiveSkip = { model: modelId, status: primaryCd.status, reason };
    skipped.push({ model: modelId, reason });
  } else {
    candidates.push(modelId);
  }

  if (failoverEnabled) {
    for (const rawId of chain) {
      const id = String(rawId || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const provider = inferProviderForModel(id, settings);
      if (!isProviderConfigured(provider, settings)) {
        skipped.push({ model: id, reason: 'no API key' });
        continue;
      }
      if (isPaidProvider(provider) && !allowPaid) {
        skipped.push({ model: id, reason: 'paid failover disabled' });
        continue;
      }
      const cd = cooldowns ? cooldowns.getCooldown(id, t) : null;
      if (cd) {
        skipped.push({ model: id, reason: `in cooldown (${formatCooldownRemaining(cd.remainingMs)} left)` });
        continue;
      }
      candidates.push(id);
    }
  }

  return { candidates, skipped, proactiveSkip };
}

function formatExhaustedError(attempts, skipped) {
  const lines = ['All eligible LLM models failed or are in cooldown:'];
  attempts.forEach((a) => {
    lines.push(`• ${a.model}: ${a.shortReason} — ${a.message}`);
  });
  skipped.forEach((s) => {
    lines.push(`• ${s.model}: skipped (${s.reason})`);
  });
  return new Error(lines.join('\n'));
}

/**
 * Orchestrates a multi-round Herta turn using canonical internal messages,
 * seamless mid-turn failover, and per-model cooldown tracking.
 */
export async function runHertaTurn({
  settings,
  primaryModel,
  priorMessages = [],
  newTurnInput = [],
  systemInstruction = '',
  previousInteractionId = null,
  tools = HERTA_INTERACTION_TOOLS,
  bridges = {},
  signal,
  onTextDelta,
  onRoundReset,
  onToolStart,
  onToolEnd,
  onFailover,
  onModelActive,
  cooldowns = cooldownManager,
  now = () => Date.now(),
  providerRunners = null,
  executeTool = executeHertaTool,
  fetchImpl = globalThis.fetch,
}) {
  const requestedModel = String(primaryModel || settings?.geminiModel || DEFAULT_GEMINI_MODEL).trim();
  const messages = buildCanonicalHistory(priorMessages, newTurnInput);
  const { candidates, skipped, proactiveSkip } = resolveCandidateModels({
    primaryModel: requestedModel,
    settings,
    cooldowns,
    now,
  });

  if (candidates.length === 0) {
    throw formatExhaustedError([], skipped);
  }

  const failoverEnabled = settings?.failover?.enabled !== false;
  const runners = {
    gemini: (ctx) => runGeminiRound({
      apiKey: getProviderApiKey('gemini', settings),
      model: ctx.model,
      requestParams: buildGeminiRequest({
        model: ctx.model,
        systemInstruction: ctx.systemInstruction,
        messages: ctx.messages,
        tools: ctx.tools,
        previousInteractionId: ctx.previousInteractionId,
        roundInput: ctx.geminiRoundInput,
        stream: true,
      }),
      signal: ctx.signal,
      onTextDelta: ctx.onTextDelta,
    }),
    openai: (ctx) => runOpenAiRound({
      apiKey: getProviderApiKey('openai', settings),
      baseUrl: settings?.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL,
      model: ctx.model,
      systemInstruction: ctx.systemInstruction,
      messages: ctx.messages,
      tools: ctx.tools,
      signal: ctx.signal,
      onTextDelta: ctx.onTextDelta,
      fetchImpl,
    }),
    anthropic: (ctx) => runAnthropicRound({
      apiKey: getProviderApiKey('anthropic', settings),
      model: ctx.model,
      systemInstruction: ctx.systemInstruction,
      messages: ctx.messages,
      tools: ctx.tools,
      signal: ctx.signal,
      onTextDelta: ctx.onTextDelta,
      fetchImpl,
    }),
    ...(providerRunners || {}),
  };

  const startedAt = now();
  const attemptedModels = new Set();
  const attempts = [];
  const failovers = [];
  let roundsExecuted = 0;

  let currentModel = candidates[0];
  let currentProvider = inferProviderForModel(currentModel, settings);
  let geminiPrevId = (!proactiveSkip && currentModel === requestedModel && currentProvider === 'gemini')
    ? (previousInteractionId || null)
    : null;
  let geminiRoundInput = null;

  if (proactiveSkip) {
    const info = {
      fromModel: requestedModel,
      toModel: currentModel,
      status: proactiveSkip.status,
      reason: proactiveSkip.reason,
      proactive: true,
      round: 0,
    };
    failovers.push(info);
    onFailover?.(info);
  }
  onModelActive?.({ model: currentModel, provider: currentProvider });

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    if (signal?.aborted) break;
    roundsExecuted += 1;

    let roundRes = null;
    while (!roundRes) {
      if (signal?.aborted) break;
      let emittedTextInRound = false;
      const wrappedOnDelta = (delta) => {
        if (delta) emittedTextInRound = true;
        onTextDelta?.(delta);
      };

      attemptedModels.add(currentModel);
      currentProvider = inferProviderForModel(currentModel, settings);
      const runner = runners[currentProvider];
      if (typeof runner !== 'function') {
        throw new Error(`Unsupported LLM provider: ${currentProvider}`);
      }

      try {
        roundRes = await runner({
          model: currentModel,
          provider: currentProvider,
          systemInstruction,
          messages,
          tools,
          previousInteractionId: currentProvider === 'gemini' ? geminiPrevId : null,
          geminiRoundInput: currentProvider === 'gemini' ? geminiRoundInput : null,
          round,
          signal,
          onTextDelta: wrappedOnDelta,
        });
      } catch (err) {
        if (signal?.aborted) break;
        const classified = classifyLlmError(err);
        attempts.push({ model: currentModel, provider: currentProvider, ...classified });

        if (!classified.failoverEligible) {
          throw new Error(classified.message);
        }

        if (cooldowns) {
          cooldowns.recordFailure(currentModel, classified);
        }

        const nextModel = failoverEnabled
          ? candidates.find((id) => !attemptedModels.has(id) && (!cooldowns || !cooldowns.isInCooldown(id, now())))
          : null;

        if (!nextModel) {
          throw formatExhaustedError(attempts, skipped);
        }

        if (emittedTextInRound) {
          onRoundReset?.();
        }
        // Drop Gemini interaction chain so fallback replays full canonical messages
        // including any tool calls/results completed in earlier rounds.
        geminiPrevId = null;
        geminiRoundInput = null;

        const prevModel = currentModel;
        currentModel = nextModel;
        currentProvider = inferProviderForModel(currentModel, settings);

        const info = {
          fromModel: prevModel,
          toModel: currentModel,
          status: classified.status,
          reason: classified.shortReason,
          proactive: false,
          round,
        };
        failovers.push(info);
        onFailover?.(info);
        onModelActive?.({ model: currentModel, provider: currentProvider });
      }
    }

    if (!roundRes || signal?.aborted) break;

    if (currentProvider === 'gemini' && roundRes.interactionId) {
      geminiPrevId = roundRes.interactionId;
    }

    const toolCalls = Array.isArray(roundRes.toolCalls) ? roundRes.toolCalls : [];
    messages.push({
      role: 'assistant',
      text: roundRes.text || '',
      toolCalls,
      ...(currentProvider === 'gemini' && Array.isArray(roundRes.rawGeminiParts) && roundRes.rawGeminiParts.length > 0
        ? { rawGeminiParts: roundRes.rawGeminiParts }
        : {}),
    });

    if (toolCalls.length === 0 || signal?.aborted) break;

    for (const fc of toolCalls) {
      onToolStart?.({
        id: fc.id,
        name: fc.name,
        args: fc.args || {},
        ...(fc.thoughtSignature ? { thoughtSignature: fc.thoughtSignature } : {}),
      });
      let result;
      try {
        result = await executeTool(fc, bridges);
      } catch (err) {
        result = { response: { ok: false, error: err?.message || String(err) } };
      }
      onToolEnd?.({
        id: fc.id,
        name: fc.name,
        response: result.response,
        attachment: result.attachment || null,
      });

      const isError = result.response?.ok === false;
      messages.push({
        role: 'tool',
        toolCallId: fc.id,
        toolName: fc.name,
        result: result.response,
        isError,
        attachment: result.attachment || null,
      });
    }

    geminiRoundInput = null;
  }

  const finishedAt = now();
  const telemetry = {
    startedAt,
    finishedAt,
    latencyMs: Math.max(0, finishedAt - startedAt),
    rounds: roundsExecuted,
    requestedModel,
    modelUsed: currentModel,
    providerUsed: currentProvider,
    failovers: [...failovers],
    attempts: attempts.map((a) => ({
      model: a.model,
      provider: a.provider,
      status: a.status,
      shortReason: a.shortReason,
    })),
  };

  return {
    modelUsed: currentModel,
    providerUsed: currentProvider,
    interactionId: currentProvider === 'gemini' ? geminiPrevId : null,
    failovers,
    telemetry,
  };
}

// ---------------------------------------------------------------------------
// Connection tests for OpenAI-compatible & Anthropic Claude
// ---------------------------------------------------------------------------

export async function testOpenAiConnection({
  apiKey = '',
  baseUrl = DEFAULT_OPENAI_BASE_URL,
  model = 'gpt-4o-mini',
  fetchImpl = globalThis.fetch,
}) {
  const endpoint = buildOpenAiEndpoint(baseUrl);
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: buildOpenAiHeaders(apiKey),
    body: JSON.stringify(buildOpenAiPayload({
      model: model || 'gpt-4o-mini',
      messages: [{ role: 'user', parts: [{ type: 'text', text: 'Reply with exactly: THE Herta is online. Try to keep up.' }] }],
      tools: [],
      stream: false,
    })),
  });
  if (!res.ok) throw await parseErrorResponse(res, 'OpenAI-compatible API');
  const json = await res.json();
  const reply = String(json?.choices?.[0]?.message?.content || 'Connected.').trim();
  return reply.slice(0, 120);
}

export async function testAnthropicConnection({
  apiKey = '',
  model = 'claude-sonnet-4-20250514',
  fetchImpl = globalThis.fetch,
}) {
  if (!String(apiKey || '').trim()) throw new Error('Enter an Anthropic API key first.');
  const res = await fetchImpl(ANTHROPIC_MESSAGES_URL, {
    method: 'POST',
    headers: buildAnthropicHeaders(apiKey),
    body: JSON.stringify(buildAnthropicPayload({
      model: model || 'claude-sonnet-4-20250514',
      messages: [{ role: 'user', parts: [{ type: 'text', text: 'Reply with exactly: THE Herta is online. Try to keep up.' }] }],
      tools: [],
      stream: false,
      maxTokens: 64,
    })),
  });
  if (!res.ok) throw await parseErrorResponse(res, 'Anthropic Claude API');
  const json = await res.json();
  const reply = (Array.isArray(json?.content) ? json.content : [])
    .filter((b) => b?.type === 'text' && b.text)
    .map((b) => b.text)
    .join('')
    .trim();
  return (reply || 'Connected.').slice(0, 120);
}
