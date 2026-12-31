import { GoogleGenAI } from '@google/genai';
import { DEFAULT_GEMINI_MODEL } from '../settings.js';
import { HERTA_INTERACTION_TOOLS, executeHertaTool } from './tools.js';

const MAX_TOOL_ROUNDS = 4;

function normalizeError(err) {
  const msg = err?.message || String(err || 'Unknown Gemini error');
  if (/API_KEY_INVALID|API key not valid/i.test(msg)) return 'Invalid Gemini API key. Check Settings → Herta AI.';
  if (/quota|429/i.test(msg)) return 'Gemini rate/quota limit hit (429). Wait a moment or check your billing/tier.';
  if (/not found|404/i.test(msg)) return `Model not found — pick a current model (e.g. ${DEFAULT_GEMINI_MODEL} or gemini-3.5-flash-lite) or click Fetch Live Models. (${msg})`;
  return msg;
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

  const ai = new GoogleGenAI({ apiKey });
  let prevId = previousInteractionId || null;
  let currentInput = userInput;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    if (signal?.aborted) break;

    let stream;
    try {
      stream = await ai.interactions.create(
        {
          model: model || DEFAULT_GEMINI_MODEL,
          input: currentInput,
          system_instruction: systemInstruction,
          tools: HERTA_INTERACTION_TOOLS,
          ...(prevId ? { previous_interaction_id: prevId } : {}),
          stream: true,
        },
        signal ? { signal } : undefined,
      );
    } catch (err) {
      if (signal?.aborted) break;
      throw new Error(normalizeError(err));
    }

    const stepsByIndex = new Map();
    const functionCalls = [];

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
              if (c?.type === 'text' && c.text) onTextDelta?.(c.text);
            }
          }
        } else if (type === 'step.delta') {
          const step = stepsByIndex.get(ev.index);
          if (ev.delta?.type === 'text' && ev.delta.text && (!step || step.type === 'model_output')) {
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
          throw new Error(ev.error?.message || 'Gemini interaction error');
        }
      }
    } catch (err) {
      if (signal?.aborted) break;
      throw new Error(normalizeError(err));
    }

    if (functionCalls.length === 0 || signal?.aborted) break;

    const toolResults = [];
    for (const fc of functionCalls) {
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
    throw new Error(normalizeError(err));
  }
}

const EXCLUDE_RE = /(embedding|imagen|veo|tts|transcribe|live|aqa|lyria|robotics|gemini-2\.0|gemini-1\.5)/i;
const PRIORITY = ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-4-carbon'];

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
    throw new Error(normalizeError(err));
  }
}
