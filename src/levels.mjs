import { SKILLS } from './config.mjs';

/**
 * Resolve a requirement's skill name against a player's level map.
 * Returns null when the value cannot be determined from WikiSync data.
 */
export function effectiveLevel(skill, levels) {
  if (skill === 'Total level') {
    // Sum over the 29 real skills, not just the ones present in `levels`. A
    // missing skill floors at 1 everywhere else in this file (see the
    // single-skill branch below), so Total level must floor each unentered
    // skill at 1 too - otherwise it under-reports and hides Total-level-gated
    // tasks a player genuinely qualifies for. This guard intentionally
    // duplicates the one below rather than sharing a helper: the two floor at
    // different values (1 here per summand, vs null for Combat), and that
    // difference must stay visible at each call site.
    return SKILLS.reduce(
      (sum, s) => sum + (typeof levels[s] === 'number' ? levels[s] : 1), 0);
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
