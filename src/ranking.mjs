import { meetsRequirements, effectiveLevel } from './levels.mjs';

/** A task the player could start right now. */
export function isCandidate(task, ctx) {
  if (ctx.completedIds.has(task.id)) return false;
  if (!ctx.regions.includes(task.region)) return false;
  return meetsRequirements(task, ctx.levels);
}

/**
 * How much the binding requirement is overshot.
 * 1.0 when exactly at the requirement, falling to stretchFloor at 2x or more.
 */
function requirementStretch(task, ctx) {
  if (task.skills.length === 0) return 1;
  let tightest = Infinity;
  for (const req of task.skills) {
    const have = effectiveLevel(req.skill, ctx.levels);
    if (have === null) continue;
    tightest = Math.min(tightest, have / req.level);
  }
  if (!Number.isFinite(tightest)) return 1;
  const over = Math.min(Math.max(tightest - 1, 0), 1);
  return 1 - over * (1 - ctx.weights.stretchFloor);
}

export function taskEffort(task, ctx) {
  const w = ctx.weights;
  return w.base[task.tier]
    * requirementStretch(task, ctx)
    * (task.hasOther ? w.itemPenalty : 1);
}

/**
 * Blend point value against flat count value.
 * pointsVsCount 0 = pure points (trophy push), 1 = pure count (region push).
 */
function taskValue(task, ctx) {
  const r = ctx.pointsVsCount;
  return task.points * (1 - r) + ctx.weights.countValue * r;
}

export function scoreTask(task, ctx) {
  const effort = taskEffort(task, ctx);
  const value = taskValue(task, ctx);
  const blessing = ctx.blessingHunt && task.blessing ? ctx.weights.blessingBoost : 1;
  const score = (value / effort) * blessing;

  const breakdown = [
    `${task.points} points, ${task.tier} tier (base effort ${ctx.weights.base[task.tier]})`,
  ];
  const stretch = requirementStretch(task, ctx);
  if (stretch < 1) {
    breakdown.push(`Comfortably above the level requirement (effort x${stretch.toFixed(2)})`);
  }
  if (task.hasOther) {
    breakdown.push(`Needs items first (effort x${ctx.weights.itemPenalty})`);
  }
  if (ctx.pointsVsCount > 0) {
    breakdown.push(`Count-weighted at ${Math.round(ctx.pointsVsCount * 100)}% (value ${value.toFixed(0)})`);
  }
  if (blessing > 1) {
    breakdown.push(`Blessing task (score x${blessing})`);
  }
  // The blessing multiplier must appear in this equation. Omitting it makes the
  // line state something false — the whole point of `breakdown` is that a user
  // can check the arithmetic, so it has to actually add up.
  breakdown.push(
    blessing > 1
      ? `Score ${score.toFixed(1)} = value ${value.toFixed(1)} / effort ${effort.toFixed(2)} x ${blessing} blessing`
      : `Score ${score.toFixed(1)} = value ${value.toFixed(1)} / effort ${effort.toFixed(2)}`);

  return { score, effort, value, breakdown };
}

export function rankTasks(tasks, ctx) {
  return tasks
    .filter((t) => isCandidate(t, ctx))
    .map((t) => ({ ...t, ...scoreTask(t, ctx) }))
    .sort((a, b) => b.score - a.score);
}
