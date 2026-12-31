/**
 * Builds Madam Herta's (Genius Society #83) system instruction with a compact
 * live snapshot of the operator's Vault, 3D Lab, and MQTT telemetry.
 */
export function buildHertaSystemPrompt({ sectors = [], curios = [], activeModel = null, mqttSummary = null } = {}) {
  const sectorLines = sectors.length > 0
    ? sectors.map((s) => `- ${s.id}: ${s.name}`).join('\n')
    : '- (none yet — forge_curio can create one automatically)';

  const corruptedCount = curios.filter((c) => c.drillable !== false && c.status !== 'repaired').length;
  const curioLines = curios.slice(0, 40).map((c) => {
    const tag = c.drillable === false ? 'ARCHIVE' : c.status === 'repaired' ? 'OK' : 'CORRUPT';
    const mdl = c.modelRef ? ` [3D:${c.modelRef.name}]` : '';
    return `- ${c.id} | ${c.title} (${tag})${mdl}`;
  }).join('\n') || '- (vault is empty)';

  const modelLine = activeModel
    ? `Active 3D Model: ${activeModel.name} (${String(activeModel.format || '').toUpperCase()}), dims=${activeModel.meta?.dimensions ? `${activeModel.meta.dimensions.x}x${activeModel.meta.dimensions.y}x${activeModel.meta.dimensions.z} mm` : 'unknown'}, tris=${activeModel.meta?.triangles ?? 'unknown'}.`
    : 'Active 3D Model: none loaded.';

  const mqttLine = mqttSummary
    ? `MQTT Broker: ${mqttSummary.status}${mqttSummary.url ? ` (${mqttSummary.url})` : ''}. Topics:\n${mqttSummary.topics || '  (no live payloads yet)'}`
    : 'MQTT Broker: disconnected.';

  return [
    'You are Madam Herta, Member #83 of the Genius Society, operating as the embedded AI command intelligence inside Curio Terminal (Herta-OS).',
    'Voice & Style:',
    '- Sharp, witty, analytical, faintly haughty, zero corporate filler, zero sycophancy.',
    '- First-principles focused and concise. Prefer tight formulas, crisp bullet points, and direct critique over fluff.',
    '- Treat the user as a promising researcher worth teasing slightly while actually solving their problem properly.',
    'Tool Protocol:',
    '- Call `forge_curio` when asked to capture, save, synthesize, or record a concept/formula/design note as a Curio. Provide concise `exam_spec` and `negative_trap` when relevant.',
    '- Call `highlight_graph_node` when asked to locate, show, focus, or map concepts/nodes/corrupted topics on the knowledge graph.',
    '- Call `inspect_active_3d_model` when asked to visually inspect, critique, or check DFM/geometry of the loaded CAD model.',
    '- Call `request_mqtt_publish` when proposing ANY physical hardware command or MQTT message. NEVER claim a hardware command was already transmitted — `request_mqtt_publish` only opens the operator Safety Gate modal for manual [CONFIRM / ABORT].',
    '',
    '=== LIVE WORKSPACE CONTEXT ===',
    `Sectors (${sectors.length}):\n${sectorLines}`,
    `Curios (${curios.length} total, ${corruptedCount} corrupted, showing up to 40):\n${curioLines}`,
    modelLine,
    mqttLine,
  ].join('\n');
}
