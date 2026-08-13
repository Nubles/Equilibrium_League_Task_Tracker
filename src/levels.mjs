// Skills that are computed or derived, not fetched from real data.
// Combat level is an alternate wiki spelling for Combat.
const PSEUDO = new Set(['Total level', 'Combat', 'Combat level']);

/**
 * Resolve a requirement's skill name against a player's level map.
 * Returns null when the value cannot be determined from WikiSync data.
 */
export function effectiveLevel(skill, levels) {
  if (skill === 'Total level') {
    // Numeric guard matches the single-skill branch below. Without it a stray
    // non-numeric entry would turn `sum + lvl` into string concatenation and
    // silently corrupt every Total-level comparison.
    return Object.entries(levels)
      .filter(([name, lvl]) => !PSEUDO.has(name) && typeof lvl === 'number')
      .reduce((sum, [, lvl]) => sum + lvl, 0);
  }
  if (skill === 'Combat' || skill === 'Combat level') {
    return typeof levels.Combat === 'number' ? levels.Combat : null;
  }
  return typeof levels[skill] === 'number' ? levels[skill] : 1;
}

/**
 * Requirements the player does not currently satisfy.
 *
 * `have` stays `null` when the level cannot be determined. Reporting 0 would be
 * a lie — Combat level 0 does not exist in RuneScape — and any caller that
 * displayed it would state something false rather than "unknown".
 */
export function unmetRequirements(task, levels) {
  const out = [];
  for (const req of task.skills) {
    const have = effectiveLevel(req.skill, levels);
    if (have === null || have < req.level) {
      out.push({ skill: req.skill, level: req.level, have });
    }
  }
  return out;
}

export function meetsRequirements(task, levels) {
  return unmetRequirements(task, levels).length === 0;
}
