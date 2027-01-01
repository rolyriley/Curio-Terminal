import { GoogleGenAI } from '@google/genai';
import { DEFAULT_GEMINI_MODEL } from '../settings.js';
import { HERTA_INTERACTION_TOOLS, executeHertaTool } from './tools.js';

const MAX_TOOL_ROUNDS = 4;

function extractHttpStatus(err) {
  const direct = Number(err?.status ?? err?.statusCode ?? err?.code ?? err?.response?.status);
  if (Number.isInteger(direct) && direct >= 400 && direct < 600) return direct;
  const msg = String(err?.message || err || '');
  const m = /\b(400|401|402|403|404|408|409|422|429|500|502|503|504)\b/.exec(msg);
  return m ? Number(m[1]) : 0;
}

function createNormalizedGeminiError(err) {
  const rawMsg = err?.message || String(err || 'Unknown Gemini error');
  const status = extractHttpStatus(err);
  let msg = rawMsg;
  if (/API_KEY_INVALID|API key not valid/i.test(rawMsg)) {
    msg = 'Invalid Gemini API key. Check Settings → Herta AI.';
  } else if (status === 429 || /quota|429/i.test(rawMsg)) {
    msg = `Gemini rate/quota limit hit (429). ${rawMsg}`;
  } else if (status === 503 || /unavailable|overloaded/i.test(rawMsg)) {
    msg = `Gemini service overloaded (503). ${rawMsg}`;
  } else if (status === 404 || /not found|404/i.test(rawMsg)) {
    msg = `Model not found — pick a current model (e.g. ${DEFAULT_GEMINI_MODEL} or gemini-3.5-flash-lite) or click Fetch Live Models. (${rawMsg})`;
  }
  const out = new Error(msg);
  if (status) out.status = status;
  out.rawMessage = rawMsg;
  return out;
}

function normalizeError(err) {
  return createNormalizedGeminiError(err).message;
}

/**
 * Parses Gemini candidate `parts` preserving raw parts (including `thought`
 * and `thoughtSignature` / `thought_signature`) verbatim while extracting
 * visible text deltas and structured tool calls.
 */
export function parseGeminiCandidateParts(parts = []) {
  const visibleChunks = [];
  const toolCalls = [];
  const rawParts = [];

  for (const part of Array.isArray(parts) ? parts : []) {
    if (!part || typeof part !== 'object') continue;
    const sig = typeof part.thoughtSignature === 'string' && part.thoughtSignature
      ? part.thoughtSignature
      : (typeof part.thought_signature === 'string' && part.thought_signature ? part.thought_signature : null);

    if (part.functionCall && typeof part.functionCall === 'object') {
      const fc = part.functionCall;
      const name = String(fc.name || '').trim();
      const args = fc.args && typeof fc.args === 'object' ? fc.args : {};
      const providerCallId = typeof fc.id === 'string' && fc.id.trim() ? fc.id.trim() : null;
      const id = providerCallId || `${name || 'call'}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (name) {
        toolCalls.push({
          id,
          providerCallId,
          name,
          args,
          ...(sig ? { thoughtSignature: sig } : {}),
        });
      }
      const rawPart = {
        functionCall: {
          name,
          args,
          ...(providerCallId ? { id: providerCallId } : {}),
        },
        ...(sig ? { thoughtSignature: sig } : {}),
      };
      rawParts.push(rawPart);
      continue;
    }

    if (part.thought === true) {
      const rawPart = { ...part };
      if (sig) {
        rawPart.thoughtSignature = sig;
        delete rawPart.thought_signature;
      }
      rawParts.push(rawPart);
      continue;
    }

    if (typeof part.text === 'string') {
      if (part.text) visibleChunks.push(part.text);
      const rawPart = { ...part };
      if (sig) {
        rawPart.thoughtSignature = sig;
        delete rawPart.thought_signature;
      }
      rawParts.push(rawPart);
      continue;
    }

    const cloned = { ...part };
    if (sig) {
      cloned.thoughtSignature = sig;
      delete cloned.thought_signature;
    }
    rawParts.push(cloned);
  }

  return {
    visibleText: visibleChunks.join(''),
    toolCalls,
    rawParts,
  };
}

function appendCoalescedRawParts(target, incoming) {
  for (const part of incoming) {
    const isPlainText = typeof part?.text === 'string'
      && !part.thought
      && !part.thoughtSignature
      && !part.functionCall
      && !part.inlineData;
    const prev = target[target.length - 1];
    const prevIsPlainText = prev
      && typeof prev.text === 'string'
      && !prev.thought
      && !prev.thoughtSignature
      && !prev.functionCall
      && !prev.inlineData;
    if (isPlainText && prevIsPlainText) {
      target[target.length - 1] = { ...prev, text: prev.text + part.text };
    } else {
      target.push(part);
    }
  }
}

function extractResponseText(res) {
  const parts = res?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    return parseGeminiCandidateParts(parts).visibleText.trim();
  }
  if (typeof res?.text === 'string' && res.text.trim()) return res.text.trim();
  return '';
}

/**
 * Executes a single streaming Gemini `models.generateContentStream` round.
 * Preserves `candidates[0].content.parts` (including `thought` and
 * `thoughtSignature`) verbatim and preserves numeric HTTP status codes on errors.
 */
export async function runGeminiRound({
  apiKey,
  model,
  requestParams,
  signal,
  onTextDelta,
}) {
  if (!apiKey) {
    const err = new Error('No Gemini API key configured. Open Settings → Herta AI (BYOK).');
    err.status = 401;
    throw err;
  }

  const ai = new GoogleGenAI({ apiKey });
  const contents = requestParams?.contents ?? requestParams?.input ?? [];
  const config = {
    ...(requestParams?.config || {}),
    ...(requestParams?.system_instruction && !requestParams?.config?.systemInstruction
      ? { systemInstruction: requestParams.system_instruction }
      : {}),
    ...(signal ? { abortSignal: signal } : {}),
  };

  let stream;
  try {
    stream = await ai.models.generateContentStream({
      model: model || requestParams?.model || DEFAULT_GEMINI_MODEL,
      contents,
      config,
    });
  } catch (err) {
    if (signal?.aborted) {
      return { text: '', toolCalls: [], rawGeminiParts: [], interactionId: null, aborted: true };
    }
    throw createNormalizedGeminiError(err);
  }

  const textChunks = [];
  const toolCalls = [];
  const rawGeminiParts = [];

  try {
    for await (const chunk of stream) {
      if (signal?.aborted) break;
      const parts = chunk?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts) || parts.length === 0) continue;
      const parsed = parseGeminiCandidateParts(parts);
      if (parsed.visibleText) {
        textChunks.push(parsed.visibleText);
        onTextDelta?.(parsed.visibleText);
      }
      if (parsed.toolCalls.length > 0) {
        toolCalls.push(...parsed.toolCalls);
      }
      if (parsed.rawParts.length > 0) {
        appendCoalescedRawParts(rawGeminiParts, parsed.rawParts);
      }
    }
  } catch (err) {
    if (signal?.aborted) {
      return { text: textChunks.join(''), toolCalls: [], rawGeminiParts, interactionId: null, aborted: true };
    }
    throw createNormalizedGeminiError(err);
  }

  return {
    text: textChunks.join(''),
    toolCalls,
    rawGeminiParts,
    interactionId: null,
    aborted: Boolean(signal?.aborted),
  };
}

/**
 * Streams a Herta turn using Gemini `generateContentStream` with full
 * `thoughtSignature` preservation across multi-round tool calling.
 */
export async function streamHertaTurn({
  apiKey,
  model,
  userInput = [],
  systemInstruction,
  bridges = {},
  signal,
  onTextDelta,
  onToolStart,
  onToolEnd,
}) {
  if (!apiKey) throw new Error('No Gemini API key configured. Open Settings → Herta AI (BYOK).');

  const inputParts = (Array.isArray(userInput) ? userInput : [{ type: 'text', text: String(userInput ?? '') }])
    .map((p) => {
      if (p?.type === 'image' && p.data) {
        return { inlineData: { mimeType: p.mimeType || p.mime_type || 'image/png', data: p.data } };
      }
      return { text: String(p?.text ?? '') };
    })
    .filter((p) => p.inlineData || p.text);

  const contents = [{ role: 'user', parts: inputParts }];
  const tools = [{
    functionDeclarations: HERTA_INTERACTION_TOOLS.map((t) => ({
      name: t.name,
      description: t.description || '',
      parameters: structuredClone(t.parameters || { type: 'object', properties: {} }),
    })),
  }];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    if (signal?.aborted) break;

    const roundRes = await runGeminiRound({
      apiKey,
      model: model || DEFAULT_GEMINI_MODEL,
      requestParams: {
        model: model || DEFAULT_GEMINI_MODEL,
        contents,
        config: {
          ...(systemInstruction ? { systemInstruction } : {}),
          tools,
        },
      },
      signal,
      onTextDelta,
    });

    if (roundRes.rawGeminiParts?.length > 0) {
      contents.push({ role: 'model', parts: roundRes.rawGeminiParts });
    }
    if (roundRes.toolCalls.length === 0 || signal?.aborted) break;

    const responseParts = [];
    for (const fc of roundRes.toolCalls) {
      onToolStart?.({
        id: fc.id,
        name: fc.name,
        args: fc.args || {},
        ...(fc.thoughtSignature ? { thoughtSignature: fc.thoughtSignature } : {}),
      });
      let result;
      try {
        result = await executeHertaTool(fc, bridges);
      } catch (err) {
        result = { response: { ok: false, error: err?.message || String(err) } };
      }
      onToolEnd?.({ id: fc.id, name: fc.name, response: result.response, attachment: result.attachment || null });

      const respObj = result.response && typeof result.response === 'object' && !Array.isArray(result.response)
        ? result.response
        : { output: result.response };
      responseParts.push({
        functionResponse: {
          ...(fc.providerCallId ? { id: fc.providerCallId } : {}),
          name: fc.name,
          response: respObj,
          ...(result.attachment?.data ? {
            parts: [{
              inlineData: {
                mimeType: result.attachment.mimeType || 'image/png',
                data: result.attachment.data,
              },
            }],
          } : {}),
        },
      });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  return { interactionId: null };
}

export async function testGeminiConnection(apiKey, model) {
  if (!apiKey) throw new Error('Enter an API key first.');
  const ai = new GoogleGenAI({ apiKey });
  try {
    const res = await ai.models.generateContent({
      model: model || DEFAULT_GEMINI_MODEL,
      contents: 'Reply with exactly: THE Herta is online. Try to keep up.',
    });
    return (extractResponseText(res) || 'Connected.').slice(0, 120);
  } catch (err) {
    throw createNormalizedGeminiError(err);
  }
}

const EXCLUDE_RE = /(embedding|imagen|veo|tts|transcribe|live|aqa|lyria|robotics|gemini-2\.0|gemini-1\.5)/i;
const PRIORITY = ['gemini-helium', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-4-carbon'];

export async function listAvailableModels(apiKey) {
  if (!apiKey) throw new Error('Enter an API key first.');
  const ai = new GoogleGenAI({ apiKey });
  try {
    const pager = await ai.models.list();
    const seen = new Set();
    let scanned = 0;
    for await (const m of pager) {
      scanned += 1;
      const id = String(m?.name || '').replace(/^models\//, '').trim();
      if (id && /^gemini-/i.test(id) && !EXCLUDE_RE.test(id)) seen.add(id);
      if (scanned >= 100) break;
    }
    const rank = (id) => {
      const i = PRIORITY.indexOf(id);
      return i >= 0 ? i : 100;
    };
    return Array.from(seen).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  } catch (err) {
    throw createNormalizedGeminiError(err);
  }
}
