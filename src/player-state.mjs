import { SKILLS, ENTERABLE } from './config.mjs';

const KEY = 'eqleague:state';

// Re-exported so this module's existing public surface (and everything that
// imports SKILLS/ENTERABLE from here) keeps working unchanged. The values now
// live in config.mjs, which levels.mjs also needs and which imports nothing,
// so keeping them there avoids a cycle.
export { SKILLS, ENTERABLE };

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

/**
 * Parse text that must actually be an exported state, rejecting anything else.
 * importState above is deliberately permissive (loadState uses it to salvage
 * whatever it can from corrupted localStorage), but that same permissiveness
 * is wrong for the Import button: pasting `{}`, `123`, or an unrelated object
 * would silently produce emptyState() and wipe the player's real data. This
 * throws unless the parsed value is a non-null, non-array object that carries
 * at least one of the three state keys, then delegates to importState for the
 * same sanitising it already does.
 */
export function parseState(text) {
  const raw = JSON.parse(text);
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Not an exported state.');
  }
  if (!('levels' in raw) && !('completedIds' in raw) && !('regions' in raw)) {
    throw new Error('Not an exported state.');
  }
  return importState(text);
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
