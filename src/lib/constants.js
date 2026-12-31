// Constants ported 1:1 from legacy index.html (sections 1 & colour themes).

export const COLOR_STYLES = {
  sky:     { badge: 'bg-sky-500/15 text-sky-300 border-sky-500/35',             dot: '#38bdf8' },
  purple:  { badge: 'bg-purple-500/15 text-purple-300 border-purple-500/35',    dot: '#a855f7' },
  emerald: { badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35', dot: '#34d399' },
  amber:   { badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35',       dot: '#fbbf24' },
  rose:    { badge: 'bg-rose-500/15 text-rose-300 border-rose-500/35',          dot: '#fb7185' },
  indigo:  { badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',    dot: '#818cf8' },
  teal:    { badge: 'bg-teal-500/15 text-teal-300 border-teal-500/35',          dot: '#2dd4bf' },
  orange:  { badge: 'bg-orange-500/15 text-orange-300 border-orange-500/35',    dot: '#fb923c' },
};
export const COLOR_KEYS = Object.keys(COLOR_STYLES);

export const QUICK_SECTOR_PRESETS = [
  { name: 'Add Maths 0606', icon: '∫', color: 'indigo' },
  { name: 'Biology 0610', icon: '🧬', color: 'emerald' },
  { name: 'Computer Science 0478', icon: '💻', color: 'teal' },
  { name: 'Physics', icon: '⚡', color: 'sky' },
  { name: 'Chemistry', icon: '⚗️', color: 'purple' },
  { name: 'English', icon: '✍️', color: 'amber' },
  { name: 'Hardware & Robotics', icon: '🤖', color: 'orange' },
  { name: 'Rabbit Holes', icon: '🌌', color: 'rose' },
  { name: 'Personal & Life', icon: '🧭', color: 'sky' },
];

export const TEMPLATES = {
  study: {
    name: 'Study / Exam', icon: '📘',
    loreLabel: 'First-Principles Lore (The "Why")',
    lorePlaceholder: 'Explain the mechanism in your own words so it clicks...',
    specLabel: 'Exam Spec (Formula / Units / Exact Definition)',
    specPlaceholder: 'Exact IGCSE formula, units, pseudocode syntax, or keyword definition...',
    trapLabel: 'Negative Curio (Careless Trap)',
    trapPlaceholder: 'What unit slip, sign error, or textbook distinction loses marks here?',
    defaultDrillable: true,
  },
  build: {
    name: 'Tech / Build', icon: '⚙️',
    loreLabel: 'Mechanism / How It Works',
    lorePlaceholder: 'Explain the circuit, mechanical principle, or software architecture...',
    specLabel: 'Key Specs / Pinout / Parameters',
    specPlaceholder: 'Voltage limits, torque specs, commands, or key equations...',
    trapLabel: 'Failure Mode / Gotcha',
    trapPlaceholder: 'What fries the driver, stalls the motor, or breaks the build?',
    defaultDrillable: true,
  },
  insight: {
    name: 'Rabbit Hole', icon: '🌌',
    loreLabel: 'The Discovery / Context',
    lorePlaceholder: 'What sparked your curiosity and what did you uncover?',
    specLabel: 'Core Takeaway / Mental Model',
    specPlaceholder: 'The crisp core insight you want to keep forever...',
    trapLabel: 'Open Thread / Next Question',
    trapPlaceholder: 'What deeper question do you want to chase next?',
    defaultDrillable: false,
  },
};

export const RARITIES = ['common', 'rare', 'mythic'];

export const QUICK_SYMBOLS = ['²', '³', '√', 'π', 'θ', 'λ', 'Δ', '±', '≤', '≥', '≠', '∞', '∫', '→', '⇌', '←', 'Ω', 'μ', '°', '×'];

export const RANK_TITLES = [
  'INITIATE', 'ARCHIVE SCRIBE', 'CURIO SEEKER', 'INDEX RESEARCHER',
  'SIMULATED SAVANT', 'GENIUS NOMINEE', 'HERTA PROTOCOL',
];

export const UNASSIGNED_SECTOR = { id: 'none', name: 'Unassigned', icon: '◈', color: 'sky' };

export const getSectorStyle = (colorKey) => COLOR_STYLES[colorKey] || COLOR_STYLES.sky;
export const getLevelFromXP = (xp) => Math.floor((xp || 0) / 100) + 1;
export const getRankName = (lvl) => RANK_TITLES[Math.min(lvl - 1, RANK_TITLES.length - 1)];
