const KEY = 'eqleague:state';

/**
 * The 29 real skills, spelled exactly as the wiki task requirements spell them.
 * A mismatch here would silently fail to satisfy requirements, so this list is
 * taken from the parsed dataset rather than typed from memory.
 */
export const SKILLS = [
  'Agility', 'Archaeology', 'Attack', 'Constitution', 'Construction', 'Cooking',
  'Crafting', 'Defence', 'Divination', 'Dungeoneering', 'Farming', 'Firemaking',
  'Fishing', 'Fletching', 'Herblore', 'Hunter', 'Invention', 'Magic', 'Mining',
  'Necromancy', 'Prayer', 'Ranged', 'Runecrafting', 'Slayer', 'Smithing',
  'Strength', 'Summoning', 'Thieving', 'Woodcutting',
];

/**
 * Combat is not a skill, but it gates 7 tasks and cannot be derived reliably
 * here, so the player enters it alongside the skills. `levels.Combat` is what
 * src/levels.mjs reads for both the "Combat" and "Combat level" requirements.
 */
export const ENTERABLE = [...SKILLS, 'Combat'];

export const MIN_LEVEL = 1;
// 152 rather than 120: Invention reaches 150 and combat level reaches 152.
export const MAX_LEVEL = 152;
export const ALWAYS_UNLOCKED = ['Global', 'Misthalin', 'Havenhythe'];

export function emptyState() {
  return { levels: {}, completedIds: [], regions: [...ALWAYS_UNLOCKED] };
}

export function setLevel(state, skill, level) {
  if (!ENTERABLE.includes(skill)) {
    throw new Error(`Unknown skill: ${skill}`);
  }
  if (!Number.isInteger(level) || level < MIN_LEVEL || level > MAX_LEVEL) {
    throw new Error(
      `Level for ${skill} must be a whole number ${MIN_LEVEL}-${MAX_LEVEL}, got ${level}`);
  }
  return { ...state, levels: { ...state.levels, [skill]: level } };
}

export function toggleTask(state, id) {
  const ids = new Set(state.completedIds);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { ...state, completedIds: [...ids].sort((a, b) => a - b) };
}

export function setRegions(state, regions) {
  return { ...state, regions: [...new Set([...ALWAYS_UNLOCKED, ...regions])] };
}

/** Parse pasted task ids. Any non-digit run separates them. */
export function parseTaskIds(text) {
  if (!text) return [];
  const ids = String(text)
    .split(/\D+/)
    .filter((token) => token !== '')
    .map(Number);
  return [...new Set(ids)].sort((a, b) => a - b);
}

export function exportState(state) {
  return JSON.stringify(state, null, 2);
}

/**
 * Rebuild a state from untrusted JSON, discarding anything that does not fit.
 * loadState routes through here too, so a corrupted or hand-edited localStorage
 * value can never put an invalid level or id into the running app.
 */
export function importState(text) {
  const raw = JSON.parse(text);
  const state = emptyState();

  if (raw && typeof raw.levels === 'object' && raw.levels !== null) {
    for (const [skill, level] of Object.entries(raw.levels)) {
      if (ENTERABLE.includes(skill)
        && Number.isInteger(level)
        && level >= MIN_LEVEL
        && level <= MAX_LEVEL) {
        state.levels[skill] = level;
      }
    }
  }

  if (Array.isArray(raw?.completedIds)) {
    const ids = raw.completedIds.filter((id) => Number.isInteger(id) && id >= 0);
    state.completedIds = [...new Set(ids)].sort((a, b) => a - b);
  }

  if (Array.isArray(raw?.regions)) {
    const named = raw.regions.filter((r) => typeof r === 'string');
    state.regions = [...new Set([...ALWAYS_UNLOCKED, ...named])];
  }

  return state;
}

export function loadState(storage) {
  try {
    const raw = storage.getItem(KEY);
    return raw ? importState(raw) : emptyState();
  } catch {
    return emptyState();
  }
}

export function saveState(storage, state) {
  storage.setItem(KEY, exportState(state));
}
