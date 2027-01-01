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

function extractInteractionText(res) {
  if (typeof res?.output_text === 'string' && res.output_text.trim()) return res.output_text.trim();
  const steps = Array.isArray(res?.steps) ? res.steps : [];
  const chunks = [];
  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const c of step.content) {
        if (c?.type === 'text' && c.text) chunks.push(c.text);
      }
    }
  }
  return chunks.join('').trim();
}

/**
 * Executes a single streaming Gemini Interactions API round.
 * Preserves numeric HTTP status codes on thrown Errors so llmAdapter can
 * classify 429 / 503 / 402 / 400 accurately.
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
  let stream;
  try {
    stream = await ai.interactions.create(
      {
        ...requestParams,
        model: model || requestParams?.model || DEFAULT_GEMINI_MODEL,
        stream: true,
      },
      signal ? { signal } : undefined,
    );
  } catch (err) {
    if (signal?.aborted) return { text: '', toolCalls: [], interactionId: requestParams?.previous_interaction_id || null, aborted: true };
    throw createNormalizedGeminiError(err);
  }

  const stepsByIndex = new Map();
  const functionCalls = [];
  const textChunks = [];
  let prevId = requestParams?.previous_interaction_id || null;

  try {
    for await (const ev of stream) {
      if (signal?.aborted) break;
      const type = ev?.event_type;
      if (type === 'interaction.created' || type === 'interaction.completed') {
        if (ev.interaction?.id) prevId = ev.interaction.id;
      } else if (type === 'step.start') {
        const step = { ...(ev.step || {}), _argsBuf: '' };
        stepsByIndex.set(ev.index, step);
        if (step.type === 'model_output' && Array.isArray(step.content)) {
          for (const c of step.content) {
            if (c?.type === 'text' && c.text) {
              textChunks.push(c.text);
              onTextDelta?.(c.text);
            }
          }
        }
      } else if (type === 'step.delta') {
        const step = stepsByIndex.get(ev.index);
        if (ev.delta?.type === 'text' && ev.delta.text && (!step || step.type === 'model_output')) {
          textChunks.push(ev.delta.text);
          onTextDelta?.(ev.delta.text);
        } else if (ev.delta?.type === 'arguments_delta' && step) {
          step._argsBuf += ev.delta.arguments || '';
        }
      } else if (type === 'step.stop') {
        const step = stepsByIndex.get(ev.index);
        if (step?.type === 'function_call') {
          let args = step.arguments && typeof step.arguments === 'object' ? step.arguments : {};
          if (step._argsBuf.trim()) {
            try {
              args = JSON.parse(step._argsBuf);
            } catch {
              /* fall back to step.arguments */
            }
          }
          functionCalls.push({
            id: step.id || `${step.name}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: step.name,
            args,
          });
        }
      } else if (type === 'error') {
        const inner = ev.error || {};
        const evErr = new Error(inner.message || 'Gemini interaction error');
        const st = Number(inner.status ?? inner.code);
        if (Number.isInteger(st) && st >= 400 && st < 600) evErr.status = st;
        throw evErr;
      }
    }
  } catch (err) {
    if (signal?.aborted) return { text: textChunks.join(''), toolCalls: [], interactionId: prevId, aborted: true };
    throw createNormalizedGeminiError(err);
  }

  return {
    text: textChunks.join(''),
    toolCalls: functionCalls,
    interactionId: prevId,
    aborted: Boolean(signal?.aborted),
  };
}

/**
 * Streams a Herta turn using the Gemini Interactions API with stateful
 * `previous_interaction_id` chaining and multi-round tool calling.
 */
export async function streamHertaTurn({
  apiKey,
  model,
  previousInteractionId = null,
  userInput = [],
  systemInstruction,
  bridges = {},
  signal,
  onTextDelta,
  onToolStart,
  onToolEnd,
}) {
  if (!apiKey) throw new Error('No Gemini API key configured. Open Settings → Herta AI (BYOK).');

  let prevId = previousInteractionId || null;
  let currentInput = userInput;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    if (signal?.aborted) break;

    const roundRes = await runGeminiRound({
      apiKey,
      model: model || DEFAULT_GEMINI_MODEL,
      requestParams: {
        model: model || DEFAULT_GEMINI_MODEL,
        input: currentInput,
        system_instruction: systemInstruction,
        tools: HERTA_INTERACTION_TOOLS,
        ...(prevId ? { previous_interaction_id: prevId } : {}),
      },
      signal,
      onTextDelta,
    });

    if (roundRes.interactionId) prevId = roundRes.interactionId;
    if (roundRes.toolCalls.length === 0 || signal?.aborted) break;

    const toolResults = [];
    for (const fc of roundRes.toolCalls) {
      onToolStart?.({ id: fc.id, name: fc.name, args: fc.args || {} });
      let result;
      try {
        result = await executeHertaTool(fc, bridges);
      } catch (err) {
        result = { response: { ok: false, error: err?.message || String(err) } };
      }
      onToolEnd?.({ id: fc.id, name: fc.name, response: result.response, attachment: result.attachment || null });

      toolResults.push({
        type: 'function_result',
        call_id: fc.id,
        name: fc.name,
        is_error: result.response?.ok === false,
        result: result.attachment?.data
          ? [
            { type: 'text', text: JSON.stringify(result.response) },
            {
              type: 'image',
              data: result.attachment.data,
              mime_type: result.attachment.mimeType || 'image/png',
            },
          ]
          : JSON.stringify(result.response),
      });
    }

    currentInput = toolResults;
  }

  return { interactionId: prevId };
}

export async function testGeminiConnection(apiKey, model) {
  if (!apiKey) throw new Error('Enter an API key first.');
  const ai = new GoogleGenAI({ apiKey });
  try {
    const res = await ai.interactions.create({
      model: model || DEFAULT_GEMINI_MODEL,
      input: 'Reply with exactly: THE Herta is online. Try to keep up.',
      store: false,
    });
    return (extractInteractionText(res) || 'Connected.').slice(0, 120);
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
