/**
 * Deterministic Cambridge IGCSE command-word calibration checker.
 * Pure module (zero DOM/Firebase imports).
 */
export const IGCSE_COMMAND_WORDS = Object.freeze([
  'State',
  'Name',
  'List',
  'Define',
  'Describe',
  'Explain',
  'Suggest',
  'Compare',
  'Calculate',
  'Evaluate',
]);

const COMMAND_RE = new RegExp(`\\b(${IGCSE_COMMAND_WORDS.join('|')})\\b`, 'i');
const CAUSAL_RE = /\b(because|therefore|causes?|so that|leads? to|results? in|due to|since|hence|as a result|consequently|means? that|which increases|which decreases)\b/i;
const COMPARE_RE = /\b(whereas|while|however|both|similarly|unlike|higher|lower|more|less|greater|smaller|faster|slower|than|in contrast|on the other hand)\b/i;
const EVAL_PRO_CON_RE = /\b(however|although|on the other hand|advantage|disadvantage|benefit|drawback|limitation|risk|trade-?off|conclude|overall|therefore)\b/i;
const NUMBER_RE = /[-+]?\d+(?:\.\d+)?/;
const UNIT_RE = /\b(mm|cm|m|km|ms|s|min|h|Hz|kHz|MHz|g|kg|N|kN|J|kJ|W|kW|V|mV|A|mA|ohm|Ω|Pa|kPa|°C|K|mol|dm3|cm3|%|rad|deg|°|m\/s|m\/s2|m\/s\^2|N\/m|kg\/m3)\b/i;

export function detectCommandWord(promptText = '') {
  const txt = String(promptText || '');
  const m = COMMAND_RE.exec(txt);
  if (!m) return null;
  return IGCSE_COMMAND_WORDS.find((w) => w.toLowerCase() === m[1].toLowerCase()) || null;
}

export function checkCommandWordCalibration(promptText = '', userAnswer = '') {
  const commandWord = detectCommandWord(promptText);
  const answer = String(userAnswer || '').trim();
  const warnings = [];
  if (!commandWord || !answer) return { commandWord, warnings };

  const words = answer.split(/\s+/).filter(Boolean).length;
  const sentences = answer.split(/[.!?]+/).filter((s) => s.trim().length > 2).length;

  if (commandWord === 'State' || commandWord === 'Name' || commandWord === 'List') {
    if (words > 30 || sentences >= 3) {
      warnings.push({
        code: 'CMD_TOO_LONG',
        label: `${commandWord}: keep it concise`,
        detail: `${commandWord} usually awards 1 mark for a short phrase or term (${words} words drafted). Avoid paragraph padding.`,
      });
    }
  }

  if (commandWord === 'Explain' || commandWord === 'Suggest') {
    if (commandWord === 'Explain' && !CAUSAL_RE.test(answer)) {
      warnings.push({
        code: 'CMD_MISSING_CAUSAL',
        label: 'Explain: missing causal link',
        detail: 'Add a causal connector ("because", "therefore", "causes", "so that", "leads to") linking mechanism to outcome.',
      });
    }
    if (words < 8) {
      warnings.push({
        code: 'CMD_TOO_BRIEF',
        label: `${commandWord}: add reasoning step`,
        detail: 'Very brief answer — verify both the observation/point AND the physical reason are stated.',
      });
    }
  }

  if (commandWord === 'Compare' && !COMPARE_RE.test(answer)) {
    warnings.push({
      code: 'CMD_MISSING_COMPARE',
      label: 'Compare: add comparative term',
      detail: 'Use comparative words ("whereas", "higher/lower", "both", "unlike", "than") to contrast both items directly.',
    });
  }

  if (commandWord === 'Calculate') {
    if (!NUMBER_RE.test(answer)) {
      warnings.push({
        code: 'CMD_MISSING_NUMBER',
        label: 'Calculate: no numerical value',
        detail: 'Show substitution and numerical result.',
      });
    } else if (!UNIT_RE.test(answer)) {
      warnings.push({
        code: 'CMD_MISSING_UNIT',
        label: 'Calculate: check SI units',
        detail: 'Verify the final numerical value includes the required unit.',
      });
    }
  }

  if (commandWord === 'Evaluate' && (!EVAL_PRO_CON_RE.test(answer) || words < 15)) {
    warnings.push({
      code: 'CMD_ONE_SIDED',
      label: 'Evaluate: weigh both sides + verdict',
      detail: 'Include at least one strength/advantage, one limitation/drawback, and a brief justified conclusion.',
    });
  }

  return { commandWord, warnings };
}
