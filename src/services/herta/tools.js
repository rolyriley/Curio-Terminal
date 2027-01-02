/**
 * Structured Gemini tool declarations and executors for Herta AI.
 *
 * SAFETY INVARIANT: This module MUST NEVER import mqttClient.js or publish
 * directly to a broker. Hardware commands only pass through
 * `bridges.proposeMqttPublish`, which opens the manual [CONFIRM / ABORT]
 * Safety Gate modal.
 */
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { memoryActions } from '../../store/memoryStore.js';
import { sandboxStore } from '../../store/sandboxStore.js';
import { inventoryStore } from '../../store/inventoryStore.js';
import { settingsStore } from '../settings.js';
import { getCalendarStatus, listEvents as listCalendarEventsRest, validateCalendarProposal } from '../googleCalendar.js';
import { getDesmosApiKey } from '../desmosLoader.js';
import { desmosActions, normalizeDesmosPlotPayload } from '../../store/desmosStore.js';
import { INVENTORY_CATEGORIES, queryInventory } from '../inventory/inventoryModel.js';
import { getActiveUiCurio, lookupCurio, queryCurios, resolveCurioStatusUpdate } from './curioQuery.js';

export const HERTA_INTERACTION_TOOLS = [
  {
    type: 'function',
    name: 'save_user_memory',
    description: 'Save or update a durable fact about the operator (learning style, weak exam topics, hardware/tools owned, project specs, preferences) across all chats and devices. Do NOT save transient one-off chatter.',
    parameters: {
      type: 'object',
      properties: {
        fact: {
          type: 'string',
          description: 'Short, crisp factual statement about the operator (max ~300 chars).',
        },
        category: {
          type: 'string',
          enum: ['academics', 'hardware', 'preferences', 'goals', 'general'],
          description: 'Category bucket for organizing the memory.',
        },
      },
      required: ['fact', 'category'],
    },
  },
  {
    type: 'function',
    name: 'delete_user_memory',
    description: 'Delete an outdated, incorrect, or unwanted saved memory about the operator by ID or matching keywords.',
    parameters: {
      type: 'object',
      properties: {
        id_or_query: {
          type: 'string',
          description: 'Memory ID shown in <USER_MEMORY> (e.g. mem_xxx) or distinctive phrase matching the fact.',
        },
      },
      required: ['id_or_query'],
    },
  },
  {
    type: 'function',
    name: 'read_curio',
    description: 'Read full Curio fields (First-Principles Lore, Exam Spec, Negative Curio, tags, sector, status, streak, links, and 3D model metadata) by ID or title. Omit id_or_title to inspect the currently open Curio.',
    parameters: {
      type: 'object',
      properties: {
        id_or_title: {
          type: 'string',
          description: 'Curio ID, exact title, or partial title/keywords. Optional if a Curio is open in the UI.',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'set_curio_status',
    description: 'Mark a Curio card REPAIRED or CORRUPTED after quizzing or grading the operator.',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Curio ID (or exact title).',
        },
        status: {
          type: 'string',
          enum: ['REPAIRED', 'CORRUPTED'],
          description: 'Target status: REPAIRED or CORRUPTED.',
        },
      },
      required: ['id', 'status'],
    },
  },
  {
    type: 'function',
    name: 'get_curio',
    description: 'Read the full contents of a specific Curio (lore/explanation, examSpec, negativeTrap, tags, sector, status, streak, outgoingLinks, backlinks, unresolvedWikiLinks, linked 3D model metadata). Omit identifier to read whichever Curio is currently open in the UI.',
    parameters: {
      type: 'object',
      properties: {
        identifier: {
          type: 'string',
          description: 'Curio ID, exact title, or partial title/keywords. Optional when a Curio is open in the UI or only one Curio exists.',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'search_curios',
    description: 'Search, list, and read full contents of matching Curios across the vault. Use empty parameters to inspect all Curios in a small vault, or filter by keyword, vault/sector, status, tag, or pinned flag.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword or phrase matched against title, lore, examSpec, negativeTrap, tags, sector name, or linked 3D model name.' },
        vault: { type: 'string', description: 'Optional Sector/Vault name or ID ("unassigned" for Curios without a sector, "all" for no filter).' },
        status: {
          type: 'string',
          enum: ['all', 'corrupted', 'repaired', 'archive'],
          description: 'Optional drill status filter.',
        },
        tag: { type: 'string', description: 'Optional tag filter (with or without leading #).' },
        pinned_only: { type: 'boolean', description: 'If true, only return starred/pinned Curios.' },
        limit: { type: 'integer', description: 'Maximum Curios to return (1–25, default 10).' },
      },
    },
  },
  {
    type: 'function',
    name: 'forge_curio',
    description: 'Create a new active-recall Curio card in a subject/project vault, sync it to Firebase, and add it to the knowledge graph.',
    parameters: {
      type: 'object',
      properties: {
        vault: { type: 'string', description: 'Target Sector/Vault name or ID. Auto-created if it does not exist.' },
        title: { type: 'string', description: 'Short crisp title for the Curio node.' },
        content: { type: 'string', description: 'First-principles explanation ("Why" / mechanism). May include [[Wiki-Links]].' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Lowercase topic tags without #.' },
        linked_ids: { type: 'array', items: { type: 'string' }, description: 'Existing Curio IDs or exact titles to bidirectionally link.' },
        exam_spec: { type: 'string', description: 'Optional exact formula, definition, units, or key spec for cold-recall drills.' },
        negative_trap: { type: 'string', description: 'Optional careless trap, failure mode, or gotcha.' },
        template: { type: 'string', description: 'Optional template: study | build | insight.' },
        rarity: { type: 'string', description: 'Optional rarity: common | rare | mythic.' },
      },
      required: ['vault', 'title', 'content'],
    },
  },
  {
    type: 'function',
    name: 'highlight_graph_node',
    description: 'Focus and highlight matching Curio, Sector, or 3D model nodes on the interactive knowledge graph.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search phrase, title, tag, sector name, or status (e.g. "corrupted").' },
      },
      required: ['query'],
    },
  },
  {
    type: 'function',
    name: 'inspect_active_3d_model',
    description: 'Capture a screenshot PNG and geometry metadata (bounding box in mm, triangle count) of the active model in the 3D Hologram Lab for visual critique.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'Engineering, DFM, or geometry question to evaluate on the screenshot.' },
      },
      required: ['question'],
    },
  },
  {
    type: 'function',
    name: 'search_inventory',
    description: 'Search the operator\'s Parts Bin & Salvage Inventory before suggesting purchases. Returns matching owned parts with quantities, measured dimensions (mm), notes, and unit cost in MYR.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword matched against part name, category, measured dimensions, or notes.' },
        category: {
          type: 'string',
          enum: ['all', ...INVENTORY_CATEGORIES],
          description: 'Optional inventory category filter.',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'request_mqtt_publish',
    description: 'Propose an MQTT command for physical hardware. NEVER executes automatically — opens a mandatory [CONFIRM / ABORT] safety gate for manual user approval.',
    parameters: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Exact MQTT topic string.' },
        payload: { type: 'string', description: 'Exact payload string (JSON or raw text).' },
        reason: { type: 'string', description: 'Concise engineering justification for why the operator should confirm or abort.' },
      },
      required: ['topic', 'payload', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'list_calendar_events',
    description: 'List upcoming Google Calendar events from the primary calendar (read-only, recurring events expanded).',
    parameters: {
      type: 'object',
      properties: {
        timeMin: { type: 'string', description: 'Optional ISO 8601 lower bound timestamp.' },
        timeMax: { type: 'string', description: 'Optional ISO 8601 upper bound timestamp.' },
        query: { type: 'string', description: 'Optional free-text filter.' },
      },
    },
  },
  {
    type: 'function',
    name: 'propose_calendar_event',
    description: 'Draft a Google Calendar event confirmation card for the operator to review. NEVER writes directly to Google Calendar.',
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'Event title.' },
        start: { type: 'string', description: 'Start ISO 8601 timestamp.' },
        end: { type: 'string', description: 'End ISO 8601 timestamp (must be after start).' },
        description: { type: 'string', description: 'Optional event notes.' },
        location: { type: 'string', description: 'Optional event location.' },
      },
      required: ['summary', 'start', 'end'],
    },
  },
  {
    type: 'function',
    name: 'run_trusted_macro',
    description: 'Execute a pre-authorized, exact-match macro ID from the operator\'s local Trusted Macros allowlist (e.g. HOME, PARK, ZERO_JOINTS, SPIDER_STAND). Unknown IDs always fall back to manual [CONFIRM / ABORT].',
    parameters: {
      type: 'object',
      properties: {
        macroId: { type: 'string', description: 'Exact macro ID from the local Trusted Macros allowlist.' },
      },
      required: ['macroId'],
    },
  },
  {
    type: 'function',
    name: 'plot_in_desmos',
    description: 'Plot LaTeX equations, curves, inequalities, or 3D surfaces inside Curio Terminal\'s built-in Desmos Lab (2D or 3D). Opens/focuses Desmos (or desktop split pane) and applies setExpression() for each item.',
    parameters: {
      type: 'object',
      properties: {
        expressions: {
          type: 'array',
          description: 'List of expressions to plot in Desmos.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Optional expression ID for updating existing curves.' },
              latex: { type: 'string', description: 'Desmos-compatible LaTeX expression (e.g. "y = x^2 - 4x + 3").' },
              color: { type: 'string', description: 'Optional hex color string (e.g. "#22d3ee").' },
            },
            required: ['latex'],
          },
        },
        mode: {
          type: 'string',
          enum: ['2d', '3d'],
          description: 'Optional calculator mode: "2d" (default) or "3d".',
        },
        bounds: {
          type: 'object',
          description: 'Optional 2D viewport bounds.',
          properties: {
            left: { type: 'number' },
            right: { type: 'number' },
            bottom: { type: 'number' },
            top: { type: 'number' },
          },
        },
        degreeMode: {
          type: 'boolean',
          description: 'Optional angle unit: true for DEG, false for RAD.',
        },
      },
      required: ['expressions'],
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

  if (name === 'save_user_memory') {
    if (sandboxStore.getState().active) {
      return { response: { ok: false, error: 'Zero-Trace Sandbox is active: user memory updates are disabled.' } };
    }
    const res = memoryActions.saveMemory({
      fact: args.fact,
      category: args.category || 'general',
      source: 'herta',
    });
    return { response: res };
  }

  if (name === 'delete_user_memory') {
    if (sandboxStore.getState().active) {
      return { response: { ok: false, error: 'Zero-Trace Sandbox is active: user memory updates are disabled.' } };
    }
    const res = memoryActions.deleteMemory(args.id_or_query, { source: 'herta' });
    return { response: res };
  }

  if (name === 'read_curio' || name === 'get_curio') {
    const state = vaultStore.getState();
    const active = getActiveUiCurio(state);
    const identifier = args.id_or_title ?? args.identifier;
    return {
      response: lookupCurio({
        curios: state.curios,
        sectors: state.sectors,
        identifier,
        activeCurioId: active?.id || null,
      }),
    };
  }

  if (name === 'set_curio_status') {
    const state = vaultStore.getState();
    const resolved = resolveCurioStatusUpdate({
      curios: state.curios,
      id: args.id,
      status: args.status,
    });
    if (!resolved.ok) {
      return { response: resolved };
    }
    const updated = vaultActions.setCurioStatus(resolved.curio.id, resolved.nextStatus);
    if (!updated) {
      return { response: { ok: false, error: 'Failed to update Curio status.' } };
    }
    return {
      response: {
        ok: true,
        id: updated.id,
        title: updated.title,
        previousStatus: String(resolved.curio.status || 'corrupted').toUpperCase(),
        status: String(updated.status || resolved.nextStatus).toUpperCase(),
        streak: updated.streak,
      },
    };
  }

  if (name === 'search_curios') {
    const state = vaultStore.getState();
    return {
      response: queryCurios({
        curios: state.curios,
        sectors: state.sectors,
        query: args.query,
        vault: args.vault,
        status: args.status,
        tag: args.tag,
        pinnedOnly: Boolean(args.pinned_only),
        limit: args.limit,
      }),
    };
  }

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

  if (name === 'search_inventory') {
    const items = inventoryStore.getState().items;
    return {
      response: queryInventory(items, {
        query: args.query,
        category: args.category,
      }),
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

  if (name === 'list_calendar_events') {
    const fn = typeof bridges.listCalendarEvents === 'function' ? bridges.listCalendarEvents : listCalendarEventsRest;
    const res = await fn({
      timeMin: args.timeMin,
      timeMax: args.timeMax,
      query: args.query,
    });
    return { response: res };
  }

  if (name === 'propose_calendar_event') {
    const sandboxActive = Boolean(sandboxStore.getState().active);
    const calStatus = typeof bridges.getCalendarStatus === 'function' ? bridges.getCalendarStatus() : getCalendarStatus();
    const settingReadOnly = Boolean(settingsStore.getState()?.calendar?.readOnly);
    const check = validateCalendarProposal({
      summary: args.summary,
      start: args.start,
      end: args.end,
      description: args.description,
      location: args.location,
      readOnly: settingReadOnly || Boolean(calStatus?.readOnly),
      sandboxActive,
    });
    if (!check.ok) {
      return { response: { ok: false, status: check.status, error: check.error } };
    }
    const proposal = {
      id: `cal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ...check.proposal,
    };
    return {
      response: {
        ok: true,
        status: 'PENDING_USER_CONFIRMATION',
        proposal,
        message: 'Calendar confirmation card rendered. Event has NOT been created yet — operator must click [Confirm & Add].',
      },
    };
  }

  if (name === 'run_trusted_macro') {
    const macroId = String(args.macroId || '').trim();
    if (!macroId) return { response: { ok: false, error: 'macroId is required.' } };
    if (typeof bridges.runTrustedMacro !== 'function') {
      return {
        response: {
          ok: false,
          status: 'BRIDGE_UNAVAILABLE',
          error: 'Hardware Telemetry bridge is not active yet.',
        },
      };
    }
    const res = await bridges.runTrustedMacro(macroId);
    return { response: res };
  }

  if (name === 'plot_in_desmos') {
    const normalized = normalizeDesmosPlotPayload(args);
    if (normalized.expressions.length === 0) {
      return {
        response: {
          ok: false,
          error: 'At least one expression with a non-empty latex string is required.',
        },
      };
    }
    const res = typeof bridges.plotInDesmos === 'function'
      ? await bridges.plotInDesmos(normalized)
      : desmosActions.plotFromHerta(normalized);
    if (res && typeof res === 'object' && 'ok' in res) {
      return { response: res };
    }
    return {
      response: {
        ok: true,
        mode: normalized.mode,
        plottedCount: normalized.expressions.length,
        expressions: normalized.expressions,
        bounds: normalized.bounds,
        degreeMode: normalized.degreeMode ?? null,
        hasApiKey: Boolean(getDesmosApiKey()),
        message: `Opened Desmos (${normalized.mode.toUpperCase()}) with ${normalized.expressions.length} expression(s).`,
      },
    };
  }

  return { response: { ok: false, error: `Unknown tool: ${name}` } };
}
