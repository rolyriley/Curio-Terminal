/**
 * Structured Gemini tool declarations and executors for Herta AI.
 *
 * SAFETY INVARIANT: This module MUST NEVER import mqttClient.js or publish
 * directly to a broker. Hardware commands only pass through
 * `bridges.proposeMqttPublish`, which opens the manual [CONFIRM / ABORT]
 * Safety Gate modal.
 */
import { Type } from '@google/genai';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';

export const HERTA_TOOL_DECLARATIONS = [
  {
    name: 'forge_curio',
    description: 'Create a new active-recall Curio card in a subject/project vault, sync it to Firebase, and add it to the knowledge graph.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        vault: { type: Type.STRING, description: 'Target Sector/Vault name or ID. Auto-created if it does not exist.' },
        title: { type: Type.STRING, description: 'Short crisp title for the Curio node.' },
        content: { type: Type.STRING, description: 'First-principles explanation ("Why" / mechanism). May include [[Wiki-Links]].' },
        tags: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Lowercase topic tags without #.' },
        linked_ids: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Existing Curio IDs or exact titles to bidirectionally link.' },
        exam_spec: { type: Type.STRING, description: 'Optional exact formula, definition, units, or key spec for cold-recall drills.' },
        negative_trap: { type: Type.STRING, description: 'Optional careless trap, failure mode, or gotcha.' },
        template: { type: Type.STRING, description: 'Optional template: study | build | insight.' },
        rarity: { type: Type.STRING, description: 'Optional rarity: common | rare | mythic.' },
      },
      required: ['vault', 'title', 'content'],
    },
  },
  {
    name: 'highlight_graph_node',
    description: 'Focus and highlight matching Curio, Sector, or 3D model nodes on the interactive knowledge graph.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Search phrase, title, tag, sector name, or status (e.g. "corrupted").' },
      },
      required: ['query'],
    },
  },
  {
    name: 'inspect_active_3d_model',
    description: 'Capture a screenshot PNG and geometry metadata (bounding box in mm, triangle count) of the active model in the 3D Hologram Lab for visual critique.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        question: { type: Type.STRING, description: 'Engineering, DFM, or geometry question to evaluate on the screenshot.' },
      },
      required: ['question'],
    },
  },
  {
    name: 'request_mqtt_publish',
    description: 'Propose an MQTT command for physical hardware. NEVER executes automatically — opens a mandatory [CONFIRM / ABORT] safety gate for manual user approval.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING, description: 'Exact MQTT topic string.' },
        payload: { type: Type.STRING, description: 'Exact payload string (JSON or raw text).' },
        reason: { type: Type.STRING, description: 'Concise engineering justification for why the operator should confirm or abort.' },
      },
      required: ['topic', 'payload', 'reason'],
    },
  },
];

function extractDefaultSpec(content) {
  const clean = String(content || '').trim();
  const firstLine = clean.split('\n').find((l) => l.trim()) || clean;
  return firstLine.length > 220 ? `${firstLine.slice(0, 217)}...` : firstLine;
}

export async function executeHertaTool(call, bridges = {}) {
  const name = call?.name;
  const args = call?.args && typeof call.args === 'object' ? call.args : {};

  if (name === 'forge_curio') {
    const state = vaultStore.getState();
    const vaultQuery = String(args.vault || 'Research').trim();
    let sector = state.sectors.find(
      (s) => s.id === vaultQuery || s.name.toLowerCase() === vaultQuery.toLowerCase(),
    );
    if (!sector) sector = vaultActions.addSector(vaultQuery, '◈', 'purple');

    const requestedLinks = Array.isArray(args.linked_ids) ? args.linked_ids : [];
    const resolvedLinkIds = requestedLinks
      .map((ref) => {
        const key = String(ref || '').trim().toLowerCase();
        const hit = state.curios.find((c) => c.id === ref || c.title.trim().toLowerCase() === key);
        return hit ? hit.id : null;
      })
      .filter(Boolean);

    const template = ['study', 'build', 'insight'].includes(args.template) ? args.template : 'study';
    const rarity = ['common', 'rare', 'mythic'].includes(args.rarity) ? args.rarity : 'rare';
    const curio = vaultActions.forgeCurio({
      title: String(args.title || 'Untitled Curio').trim(),
      sectorId: sector ? sector.id : 'none',
      template,
      rarity,
      lore: String(args.content || '').trim(),
      examSpec: String(args.exam_spec || '').trim() || extractDefaultSpec(args.content),
      negativeTrap: String(args.negative_trap || '').trim(),
      tags: Array.isArray(args.tags) ? args.tags : [],
      linkedIds: resolvedLinkIds,
      drillable: template !== 'insight',
      origin: 'herta',
    });

    return {
      response: {
        ok: true,
        id: curio.id,
        title: curio.title,
        vault: sector ? sector.name : 'Unassigned',
        linkedCount: resolvedLinkIds.length,
      },
    };
  }

  if (name === 'highlight_graph_node') {
    const query = String(args.query || '').trim();
    const { matchedIds, matchedTitles } = vaultActions.highlightGraphNodes(query);
    return {
      response: {
        ok: true,
        query,
        matchedCount: matchedIds.length,
        matchedTitles: matchedTitles.slice(0, 12),
      },
    };
  }

  if (name === 'inspect_active_3d_model') {
    if (typeof bridges.capture3DModel !== 'function') {
      return { response: { ok: false, error: '3D Hologram Lab is not mounted yet.' } };
    }
    const capture = await bridges.capture3DModel();
    if (!capture || !capture.base64) {
      return { response: { ok: false, error: 'No active 3D model is loaded in the 3D Hologram Lab.' } };
    }
    return {
      response: {
        ok: true,
        question: String(args.question || 'Inspect this 3D model.'),
        metadata: capture.metadata,
        note: 'The rendered canvas PNG is attached alongside this response.',
      },
      attachment: {
        mimeType: 'image/png',
        data: capture.base64,
        dataUrl: capture.dataUrl,
      },
    };
  }

  if (name === 'request_mqtt_publish') {
    const topic = String(args.topic || '').trim();
    const payload = typeof args.payload === 'string' ? args.payload : JSON.stringify(args.payload ?? '');
    const reason = String(args.reason || 'Requested by Herta AI').trim();
    if (!topic) return { response: { ok: false, error: 'Topic is required.' } };
    if (typeof bridges.proposeMqttPublish !== 'function') {
      return {
        response: {
          ok: false,
          status: 'BRIDGE_UNAVAILABLE',
          error: 'MQTT Hardware Bridge is not active yet.',
        },
      };
    }
    bridges.proposeMqttPublish({ topic, payload, reason, source: 'herta' });
    return {
      response: {
        ok: true,
        status: 'PENDING_USER_CONFIRMATION',
        topic,
        payload,
        message: 'Hardware Safety Gate opened for manual [CONFIRM / ABORT]. Do NOT assume the command was transmitted.',
      },
    };
  }

  return { response: { ok: false, error: `Unknown tool: ${name}` } };
}
