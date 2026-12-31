import { GoogleGenAI } from '@google/genai';
import { HERTA_TOOL_DECLARATIONS, executeHertaTool } from './tools.js';

const MAX_TOOL_ROUNDS = 4;

function normalizeError(err) {
  const msg = err?.message || String(err || 'Unknown Gemini error');
  if (/API_KEY_INVALID|API key not valid/i.test(msg)) return 'Invalid Gemini API key. Check Settings → Herta AI.';
  if (/quota|429/i.test(msg)) return 'Gemini rate/quota limit hit (429). Wait a moment or check your billing/tier.';
  if (/not found|404/i.test(msg)) return `Model not found — verify the Model ID in Settings. (${msg})`;
  return msg;
}

/**
 * Streams a Herta turn with multi-round function calling while preserving raw
 * candidate `Part` objects (required for Gemini 2.5/3 thoughtSignature).
 */
export async function streamHertaTurn({
  apiKey,
  model,
  historyContents = [],
  userParts = [],
  systemInstruction,
  bridges = {},
  signal,
  onTextDelta,
  onToolStart,
  onToolEnd,
}) {
  if (!apiKey) throw new Error('No Gemini API key configured. Open Settings → Herta AI (BYOK).');

  const ai = new GoogleGenAI({ apiKey });
  const contents = [...historyContents, { role: 'user', parts: userParts }];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    if (signal?.aborted) break;

    let stream;
    try {
      stream = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: HERTA_TOOL_DECLARATIONS }],
        },
      });
    } catch (err) {
      throw new Error(normalizeError(err));
    }

    const modelParts = [];
    const functionCalls = [];

    try {
      for await (const chunk of stream) {
        if (signal?.aborted) break;
        const parts = chunk?.candidates?.[0]?.content?.parts || [];
        for (const part of parts) {
          // Preserve raw part verbatim so thoughtSignature survives tool rounds.
          modelParts.push(part);
          if (!part.thought && typeof part.text === 'string' && part.text.length > 0) {
            onTextDelta?.(part.text);
          }
          if (part.functionCall) {
            functionCalls.push(part.functionCall);
          }
        }
      }
    } catch (err) {
      if (signal?.aborted) break;
      throw new Error(normalizeError(err));
    }

    if (modelParts.length > 0) {
      contents.push({ role: 'model', parts: modelParts });
    }

    if (functionCalls.length === 0 || signal?.aborted) break;

    const toolResponseParts = [];
    for (const fc of functionCalls) {
      const callId = fc.id || `${fc.name}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      onToolStart?.({ id: callId, name: fc.name, args: fc.args || {} });
      let result;
      try {
        result = await executeHertaTool(fc, bridges);
      } catch (err) {
        result = { response: { ok: false, error: err?.message || String(err) } };
      }
      onToolEnd?.({ id: callId, name: fc.name, response: result.response, attachment: result.attachment || null });

      const fr = { name: fc.name, response: result.response };
      if (fc.id) fr.id = fc.id;
      toolResponseParts.push({ functionResponse: fr });
      if (result.attachment?.data) {
        toolResponseParts.push({
          inlineData: {
            mimeType: result.attachment.mimeType || 'image/png',
            data: result.attachment.data,
          },
        });
      }
    }

    contents.push({ role: 'user', parts: toolResponseParts });
  }

  return contents;
}

export async function testGeminiConnection(apiKey, model) {
  if (!apiKey) throw new Error('Enter an API key first.');
  const ai = new GoogleGenAI({ apiKey });
  try {
    const res = await ai.models.generateContent({
      model: model || 'gemini-2.5-flash',
      contents: 'Reply with exactly: Herta-OS link nominal.',
    });
    return (res.text || 'Connected.').trim().slice(0, 120);
  } catch (err) {
    throw new Error(normalizeError(err));
  }
}
