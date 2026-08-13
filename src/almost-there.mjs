import { unmetRequirements } from './levels.mjs';

/**
 * Tasks blocked by exactly one skill, within maxGap levels, grouped by skill.
 * Answers "what should I train next, and what does it unlock?"
 */
export function almostThere(tasks, ctx, maxGap = 3) {
  const groups = new Map();

  for (const task of tasks) {
    if (ctx.completedIds.has(task.id)) continue;
    if (!ctx.regions.includes(task.region)) continue;

    const unmet = unmetRequirements(task, ctx.levels);
    if (unmet.length !== 1) continue;

    const [req] = unmet;
    // `have` is null when the level cannot be determined (Combat absent from
    // WikiSync). There is no gap to plan around, so skip rather than letting
    // null coerce to 0 and invent one.
    if (req.have === null) continue;

    const gap = req.level - req.have;
    if (gap <= 0 || gap > maxGap) continue;

    if (!groups.has(req.skill)) {
      groups.set(req.skill, {
        skill: req.skill,
        have: req.have,
        need: req.level,
        gap,
        taskCount: 0,
        totalPoints: 0,
        tasks: [],
      });
    }

    const g = groups.get(req.skill);
    g.tasks.push(task);
    g.taskCount++;
    g.totalPoints += task.points;
    if (req.level > g.need) {
      g.need = req.level;
      g.gap = req.level - g.have;
    }
  }

  return [...groups.values()].sort((a, b) => b.totalPoints - a.totalPoints);
}
