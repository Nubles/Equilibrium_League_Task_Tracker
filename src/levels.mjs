const PSEUDO = new Set(['Total level', 'Combat']);

/**
 * Resolve a requirement's skill name against a player's level map.
 * Returns null when the value cannot be determined from WikiSync data.
 */
export function effectiveLevel(skill, levels) {
  if (skill === 'Total level') {
    return Object.entries(levels)
      .filter(([name]) => !PSEUDO.has(name))
      .reduce((sum, [, lvl]) => sum + lvl, 0);
  }
  if (skill === 'Combat') {
    return typeof levels.Combat === 'number' ? levels.Combat : null;
  }
  return typeof levels[skill] === 'number' ? levels[skill] : 1;
}

/** Requirements the player does not currently satisfy. */
export function unmetRequirements(task, levels) {
  const out = [];
  for (const req of task.skills) {
    const have = effectiveLevel(req.skill, levels);
    if (have === null || have < req.level) {
      out.push({ skill: req.skill, level: req.level, have: have === null ? 0 : have });
    }
  }
  return out;
}

export function meetsRequirements(task, levels) {
  return unmetRequirements(task, levels).length === 0;
}
